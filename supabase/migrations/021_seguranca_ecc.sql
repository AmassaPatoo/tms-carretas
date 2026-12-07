-- 021 — Revisão de segurança (auditoria ECC, 2026-12-06)
-- Roda numa transação: se der erro, nada muda. Pode rodar mais de uma vez.
--
-- 1. Assinatura do cliente no link de aprovação: só aceita imagem PNG base64 válida
--    (antes, um texto malicioso podia virar código no painel de quem abrisse o orçamento).
-- 2. Dono/gerente não consegue mais religar ou trocar um sistema desligado pelo administrador,
--    nem reativar a própria empresa. A config de cada módulo continua editável.
-- 3. Financeiro: um lançamento só pode apontar para orçamento/pedido da MESMA empresa.
-- 4. Índices nas colunas usadas para filtrar por empresa e nas chaves estrangeiras.

begin;

-- ---------------------------------------------------------------------
-- 1. orc_publico_aprovar: validação estrita da assinatura
-- ---------------------------------------------------------------------
create or replace function public.orc_publico_aprovar(p_token text, p_nome text, p_assinatura jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orc_orcamentos%rowtype; v_dias int; v_meta jsonb; v_hdr jsonb;
begin
  select * into o from public.orc_orcamentos where link_token = p_token and p_token is not null and length(p_token) >= 16 for update;
  if not found then raise exception 'Link inválido ou cancelado. Peça um novo link para a empresa.'; end if;
  if o.aprovado_em is not null then raise exception 'Este orçamento já foi aprovado.'; end if;
  if o.status in ('recusado','executado') then raise exception 'Este orçamento não está mais disponível para aprovação.'; end if;
  v_dias := case when coalesce(o.dados->>'validade','') ~ '^\d{1,4}$' then (o.dados->>'validade')::int else 7 end;
  if o.data + v_dias < current_date then
    raise exception 'O prazo de validade deste orçamento venceu. Fale com a empresa para receber um orçamento atualizado.'; end if;
  if length(btrim(coalesce(p_nome,''))) < 3 then raise exception 'Digite o seu nome completo.'; end if;
  if length(btrim(p_nome)) > 120 then raise exception 'Nome muito longo.'; end if;
  if coalesce(p_assinatura->>'src','') !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$'
     or length(p_assinatura->>'src') > 400000
     or coalesce(jsonb_typeof(p_assinatura->'w'),'number') <> 'number'
     or coalesce(jsonb_typeof(p_assinatura->'h'),'number') <> 'number' then
    raise exception 'Assinatura inválida. Assine novamente.'; end if;

  begin v_hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then v_hdr := null; end;
  v_meta := jsonb_build_object('ip', coalesce(v_hdr->>'x-forwarded-for', v_hdr->>'x-real-ip'), 'navegador', left(v_hdr->>'user-agent', 300));

  update public.orc_orcamentos set
    status = 'aprovado', aprovado_em = now(), aprovado_nome = btrim(p_nome), aprovado_meta = v_meta,
    dados = coalesce(dados, '{}'::jsonb) || jsonb_build_object(
      'status', 'aprovado', 'assCliente', jsonb_build_object('src', p_assinatura->>'src', 'w', p_assinatura->'w', 'h', p_assinatura->'h'),
      'assData', to_char(current_date, 'YYYY-MM-DD'), 'assEmIso', now(),
      'assNome', btrim(p_nome), 'assVia', 'link')
  where id = o.id;
  return jsonb_build_object('ok', true, 'aprovado_em', now());
end $$;
grant execute on function public.orc_publico_aprovar(text, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Sistemas e empresas: só o administrador liga/desliga
-- ---------------------------------------------------------------------
create or replace function public.core_empresa_modulos_protege()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.core_e_admin() and (
       new.ativo is distinct from old.ativo or new.modulo is distinct from old.modulo
    or new.empresa_id is distinct from old.empresa_id or new.liberado_em is distinct from old.liberado_em) then
    raise exception 'Somente o administrador da plataforma libera ou desliga sistemas';
  end if;
  return new;
end $$;
drop trigger if exists core_empresa_modulos_protege on public.core_empresa_modulos;
create trigger core_empresa_modulos_protege before update on public.core_empresa_modulos
  for each row execute function public.core_empresa_modulos_protege();

create or replace function public.core_empresas_protege()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.core_e_admin() and new.ativo is distinct from old.ativo then
    raise exception 'Somente o administrador da plataforma ativa ou desativa empresas';
  end if;
  return new;
end $$;
drop trigger if exists core_empresas_protege on public.core_empresas;
create trigger core_empresas_protege before update on public.core_empresas
  for each row execute function public.core_empresas_protege();

revoke execute on function public.core_empresa_modulos_protege(), public.core_empresas_protege() from anon, public;

-- ---------------------------------------------------------------------
-- 3. Financeiro: lançamento e orçamento/pedido da mesma empresa
-- ---------------------------------------------------------------------
create or replace function public.fin_lancamentos_confere_empresa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.orcamento_id is not null and new.empresa_id is distinct from
     (select empresa_id from public.orc_orcamentos where id = new.orcamento_id) then
    raise exception 'O orçamento precisa ser da mesma empresa do lançamento';
  end if;
  if new.pedido_id is not null and new.empresa_id is distinct from
     (select empresa_id from public.loj_pedidos where id = new.pedido_id) then
    raise exception 'O pedido precisa ser da mesma empresa do lançamento';
  end if;
  return new;
end $$;
drop trigger if exists fin_lancamentos_confere_empresa on public.fin_lancamentos;
create trigger fin_lancamentos_confere_empresa before insert or update of empresa_id, orcamento_id, pedido_id
  on public.fin_lancamentos for each row execute function public.fin_lancamentos_confere_empresa();
revoke execute on function public.fin_lancamentos_confere_empresa() from anon, public;

-- ---------------------------------------------------------------------
-- 4. Índices (só cria se a tabela e a coluna existirem)
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
    ('orc_fotos','empresa_id'), ('orc_orcamentos','cliente_id'),
    ('cot_cotacao_itens','empresa_id'), ('cot_cotacao_itens','item_id'),
    ('cot_pedidos','loja_id'), ('cot_precos','loja_id'), ('cot_precos','pedido_id'),
    ('car_acessos','funcionario_id'),
    ('loj_pedidos','cliente_id'), ('loj_solicitacoes','produto_id'), ('loj_solicitacoes','obra_id'), ('loj_solicitacoes','orcamento_id'),
    ('rom_documentos','cliente_id'), ('core_empresa_modulos','modulo'),
    ('car_viagens','empresa_id'), ('car_despesas','viagem_id'), ('car_abastecimentos','viagem_id'),
    ('car_adiantamentos','viagem_id'), ('car_receitas','viagem_id'), ('car_ctes','viagem_id')
  ) as t(tabela, coluna)
  loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = r.tabela and column_name = r.coluna) then
      execute format('create index if not exists %I on public.%I (%I)', r.tabela || '_' || r.coluna || '_idx', r.tabela, r.coluna);
    end if;
  end loop;
end $$;

commit;

-- Conferência (opcional, depois de rodar): assinaturas antigas fora do padrão.
-- select id, numero from public.orc_orcamentos
--  where dados ? 'assCliente' and dados->'assCliente'->>'src' !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$';
