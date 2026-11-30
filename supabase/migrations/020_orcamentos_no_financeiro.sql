-- =====================================================================
--  PLATAFORMA KE — 020: ORÇAMENTOS NO FINANCEIRO E NOS RELATÓRIOS
--  Rodar DEPOIS da 018 (e da 019, se ainda não rodou: esta já inclui a 019),
--  no SQL Editor do Supabase (colar tudo → Run). Pode ser rodado de novo sem erro.
--
--  • Orçamento APROVADO ou EXECUTADO → entra no Financeiro (Loja / Site):
--      entrada "a receber" com o total, vencimento na data do orçamento;
--      saída "a pagar" com os custos (material + ajudante + transporte/outros),
--      quando preenchidos.
--    Mudou o total ou os custos → o lançamento em aberto acompanha.
--    Voltou para rascunho/enviado/recusado ou foi excluído → o lançamento
--    em aberto sai. O que já foi marcado como pago/recebido NUNCA é mexido.
--  • fin_importar_orcamentos(empresa, de, ate): traz os orçamentos fechados
--    de um período (botão "Trazer vendas e orçamentos deste mês").
--  • loj_relatorio_orcamentos(empresa, de, ate): números dos orçamentos
--    para a aba Relatórios.
--  • Já traz para o Financeiro os orçamentos fechados do mês atual.
--  Vale só para empresas com Financeiro no plano (Empresarial).
-- =====================================================================

begin;

-- 0. Correção da 019 (a regra do Financeiro chamava uma função fechada)
create or replace function public.fin_pode_usar(p_empresa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.core_e_admin()
      or (public.core_e_membro(p_empresa) and public.core_plano_tem(p_empresa, 'financeiro'));
$$;
revoke all on function public.fin_pode_usar(uuid) from public, anon;
grant execute on function public.fin_pode_usar(uuid) to authenticated;
drop policy if exists "financeiro: equipe usa" on public.fin_lancamentos;
create policy "financeiro: equipe usa" on public.fin_lancamentos for all to authenticated
  using (public.fin_pode_usar(empresa_id))
  with check (public.fin_pode_usar(empresa_id));

-- 1. Ligação lançamento ↔ orçamento (um lançamento de cada tipo por orçamento)
alter table public.fin_lancamentos
  add column if not exists orcamento_id uuid references public.orc_orcamentos(id) on delete set null;
create unique index if not exists fin_lancamentos_orc_uq on public.fin_lancamentos(orcamento_id, tipo);

-- 2. Valores digitados no orçamento ("1.234,56", "120", "R$ 80,00") → número
create or replace function public.orc_num(p text)
returns numeric language plpgsql immutable set search_path = public as $$
declare s text := regexp_replace(coalesce(p, ''), '[R$[:space:]]', '', 'g');
begin
  if s = '' then return 0; end if;
  if position(',' in s) > 0 then s := replace(replace(s, '.', ''), ',', '.'); end if;
  if s !~ '^[0-9]*\.?[0-9]+$' then return 0; end if;
  return round(s::numeric, 2);
end $$;

-- custos do orçamento = material + ajudante + transporte/outros (igual ao painel "Meus orçamentos")
create or replace function public.orc_custo(p_dados jsonb)
returns numeric language sql immutable set search_path = public as $$
  select public.orc_num(p_dados -> 'custos' ->> 'material')
       + public.orc_num(p_dados -> 'custos' ->> 'ajudante')
       + public.orc_num(p_dados -> 'custos' ->> 'outros');
$$;

-- 3. Acerta os lançamentos de um orçamento
create or replace function public.fin_sync_orcamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orc_orcamentos%rowtype; v_fechado boolean; v_custo numeric; v_nome text;
begin
  select * into o from public.orc_orcamentos where id = p_id;
  if not found then
    delete from public.fin_lancamentos where orcamento_id = p_id and pago_em is null;
    return;
  end if;
  if not public.core_plano_tem(o.empresa_id, 'financeiro') then return; end if;

  v_fechado := o.status in ('aprovado', 'executado');
  v_custo := public.orc_custo(o.dados);
  v_nome := 'Orçamento nº ' || lpad(o.numero::text, 4, '0') || coalesce(' · ' || nullif(btrim(o.cliente_nome), ''), '');

  -- entrada: o que o cliente vai pagar
  if v_fechado and o.total > 0 then
    insert into public.fin_lancamentos (empresa_id, tipo, descricao, categoria, valor, vencimento, orcamento_id, criado_por)
    values (o.empresa_id, 'entrada', left(v_nome, 120), 'Orçamentos', o.total, o.data, o.id, null)
    on conflict (orcamento_id, tipo) do update set valor = excluded.valor, descricao = excluded.descricao
      where public.fin_lancamentos.pago_em is null;
  else
    delete from public.fin_lancamentos where orcamento_id = o.id and tipo = 'entrada' and pago_em is null;
  end if;

  -- saída: custos da obra
  if v_fechado and v_custo > 0 then
    insert into public.fin_lancamentos (empresa_id, tipo, descricao, categoria, valor, vencimento, orcamento_id, criado_por)
    values (o.empresa_id, 'saida', left('Custos · ' || v_nome, 120), 'Custos de obra', v_custo, o.data, o.id, null)
    on conflict (orcamento_id, tipo) do update set valor = excluded.valor, descricao = excluded.descricao
      where public.fin_lancamentos.pago_em is null;
  else
    delete from public.fin_lancamentos where orcamento_id = o.id and tipo = 'saida' and pago_em is null;
  end if;
end $$;
revoke all on function public.fin_sync_orcamento(uuid) from public, anon, authenticated;

-- 4. Gatilhos: o orçamento é salvo a cada digitação, então só age quando muda o que importa
create or replace function public.fin_orcamento_mudou()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.total is not distinct from old.total
     and new.numero is not distinct from old.numero
     and new.cliente_nome is not distinct from old.cliente_nome
     and (new.dados -> 'custos') is not distinct from (old.dados -> 'custos') then
    return new;
  end if;
  perform public.fin_sync_orcamento(new.id);
  return new;
end $$;
drop trigger if exists fin_orcamento_mudou on public.orc_orcamentos;
create trigger fin_orcamento_mudou after insert or update on public.orc_orcamentos
  for each row execute function public.fin_orcamento_mudou();

-- excluído: tira os lançamentos em aberto (os pagos ficam, sem o vínculo)
create or replace function public.fin_orcamento_excluido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.fin_lancamentos where orcamento_id = old.id and pago_em is null;
  return old;
end $$;
drop trigger if exists fin_orcamento_excluido on public.orc_orcamentos;
create trigger fin_orcamento_excluido before delete on public.orc_orcamentos
  for each row execute function public.fin_orcamento_excluido();

-- 5. Botão "Trazer vendas e orçamentos deste mês"
create or replace function public.fin_importar_orcamentos(p_empresa uuid, p_de date, p_ate date)
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.fin_pode_usar(p_empresa) then
    raise exception 'Controle financeiro faz parte do plano Empresarial.';
  end if;
  for r in select o.id from public.orc_orcamentos o
            where o.empresa_id = p_empresa and o.status in ('aprovado', 'executado') and o.total > 0
              and o.data between p_de and p_ate
              and not exists (select 1 from public.fin_lancamentos f where f.orcamento_id = o.id and f.tipo = 'entrada')
  loop
    perform public.fin_sync_orcamento(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fin_importar_orcamentos(uuid, date, date) from public, anon;
grant execute on function public.fin_importar_orcamentos(uuid, date, date) to authenticated;

-- 6. Relatórios: números dos orçamentos no período
create or replace function public.loj_relatorio_orcamentos(p_empresa uuid, p_de date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not ((public.core_e_membro(p_empresa) and public.core_plano_tem(p_empresa, 'relatorios')) or public.core_e_admin()) then
    raise exception 'Relatórios fazem parte do plano Empresarial.';
  end if;
  if p_ate < p_de or p_ate - p_de > 400 then raise exception 'Escolha um período de até 400 dias.'; end if;
  return jsonb_build_object(
    'fechados', (select jsonb_build_object(
        'qtd', count(*) filter (where fech),
        'total', coalesce(sum(total) filter (where fech), 0),
        'gasto', coalesce(sum(custo) filter (where fech and custo > 0), 0),
        'total_com_custo', coalesce(sum(total) filter (where fech and custo > 0), 0),
        'sem_custo', count(*) filter (where fech and custo = 0),
        'sem_custo_total', coalesce(sum(total) filter (where fech and custo = 0), 0),
        'recusados', count(*) filter (where status = 'recusado'))
      from (select status, total, status in ('aprovado', 'executado') fech, public.orc_custo(dados) custo
              from public.orc_orcamentos where empresa_id = p_empresa and data between p_de and p_ate) x),
    'aguardando', (select jsonb_build_object(
        'qtd', count(*), 'total', coalesce(sum(total), 0),
        'gasto', coalesce(sum(custo) filter (where custo > 0), 0),
        'total_com_custo', coalesce(sum(total) filter (where custo > 0), 0))
      from (select total, public.orc_custo(dados) custo from public.orc_orcamentos
             where empresa_id = p_empresa and status = 'enviado') y),
    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', data, 'qtd', n, 'total', t) order by data) from (
        select data, count(*) n, sum(total) t from public.orc_orcamentos
         where empresa_id = p_empresa and status in ('aprovado', 'executado') and data between p_de and p_ate group by 1) z), '[]'));
end $$;
revoke all on function public.loj_relatorio_orcamentos(uuid, date, date) from public, anon;
grant execute on function public.loj_relatorio_orcamentos(uuid, date, date) to authenticated;

-- 7. Traz os orçamentos fechados do mês atual
do $$ declare r record; begin
  for r in select id from public.orc_orcamentos
            where status in ('aprovado', 'executado') and data >= date_trunc('month', current_date)::date
  loop perform public.fin_sync_orcamento(r.id); end loop;
end $$;

commit;
