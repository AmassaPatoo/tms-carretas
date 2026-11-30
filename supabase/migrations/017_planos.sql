-- =====================================================================
--  PLATAFORMA KE — 017: PLANOS (Essencial, Profissional, Empresarial)
--  Rodar DEPOIS da 016, no SQL Editor do Supabase (colar tudo → Run).
--  Pode ser rodado de novo sem erro. Não altera nem apaga dados existentes.
--
--  O plano de cada empresa continua sendo escolhido no Painel Dev
--  (dev_empresa_opcoes.plano). Esta migração faz o sistema OBEDECER ao plano:
--
--                         Essencial   Profissional   Empresarial
--    Produtos no catálogo     50          500           5.000
--    Pessoas na equipe         1            3          sem limite
--    Carrinho, Pix, estoque,   —            ✓              ✓
--      pedidos pelo site       (pede pelo WhatsApp, produto a produto)
--    Banners do topo        1 imagem    até 6, alternando  até 6
--    Relatórios de vendas      —            —              ✓
--    Controle financeiro       —            —              ✓
--    Domínio próprio           —            —              ✓
--
--  Empresa sem plano, "Lançamento", "Cortesia" ou qualquer outro nome
--  = TUDO LIBERADO (ninguém perde o que já usa).
--
--  • core_plano_recursos(empresa) → o que a empresa pode usar (jsonb)
--  • core_meu_plano(empresa)      → o mesmo, para o painel da empresa
--  • travas no banco: produtos, equipe, pedidos do site, domínio
--  • loj_publico_loja passa a mandar os recursos para o site
--  • fin_lancamentos: contas a pagar e a receber (Empresarial)
--  • vendas pagas da loja entram sozinhas no financeiro
--  • loj_relatorio(empresa, de, ate): números de vendas (Empresarial)
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. O QUE CADA PLANO LIBERA
-- ---------------------------------------------------------------------
create or replace function public.core_plano_codigo(p_empresa uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when n like 'essencial%'    then 'essencial'
    when n like 'profissional%' then 'profissional'
    when n like 'empresarial%'  then 'empresarial'
    else 'completo' end
  from (select translate(lower(btrim(coalesce(
                 (select plano from public.dev_empresa_opcoes where empresa_id = p_empresa), ''))),
               'áàâãéêíóôõúç', 'aaaaeeiooouc') as n) x;
$$;

create or replace function public.core_plano_recursos(p_empresa uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case public.core_plano_codigo(p_empresa)
    when 'essencial' then jsonb_build_object('plano', 'essencial', 'nome', 'Essencial',
      'max_produtos', 50, 'max_equipe', 1, 'vendas_online', false, 'banners', false,
      'relatorios', false, 'financeiro', false, 'dominio', false)
    when 'profissional' then jsonb_build_object('plano', 'profissional', 'nome', 'Profissional',
      'max_produtos', 500, 'max_equipe', 3, 'vendas_online', true, 'banners', true,
      'relatorios', false, 'financeiro', false, 'dominio', false)
    when 'empresarial' then jsonb_build_object('plano', 'empresarial', 'nome', 'Empresarial',
      'max_produtos', 5000, 'max_equipe', null, 'vendas_online', true, 'banners', true,
      'relatorios', true, 'financeiro', true, 'dominio', true)
    else jsonb_build_object('plano', 'completo', 'nome', 'Completo',
      'max_produtos', null, 'max_equipe', null, 'vendas_online', true, 'banners', true,
      'relatorios', true, 'financeiro', true, 'dominio', true)
  end;
$$;

create or replace function public.core_plano_tem(p_empresa uuid, p_recurso text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((public.core_plano_recursos(p_empresa) ->> p_recurso)::boolean, false);
$$;

-- Para o painel da empresa (e para o administrador)
create or replace function public.core_meu_plano(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.core_e_membro(p_empresa) or public.core_e_admin()) then
    raise exception 'Sem acesso a esta empresa.';
  end if;
  return public.core_plano_recursos(p_empresa)
    || jsonb_build_object(
         'produtos', (select count(*) from public.loj_produtos where empresa_id = p_empresa),
         'equipe',   (select count(*) from public.core_membros where empresa_id = p_empresa));
end $$;

revoke all on function public.core_plano_codigo(uuid), public.core_plano_recursos(uuid),
               public.core_plano_tem(uuid, text), public.core_meu_plano(uuid) from public, anon;
grant execute on function public.core_meu_plano(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 2. TRAVAS NO BANCO (valem mesmo se alguém burlar a tela)
-- ---------------------------------------------------------------------

-- 2a. Limite de produtos
create or replace function public.plano_trava_produtos()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int;
begin
  v_max := (public.core_plano_recursos(new.empresa_id) ->> 'max_produtos')::int;
  if v_max is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('plano-produtos-' || new.empresa_id::text));
  select count(*) into v_n from public.loj_produtos where empresa_id = new.empresa_id;
  if v_n >= v_max then
    raise exception 'Seu plano permite até % produtos. Fale com a gente para mudar de plano.', v_max
      using errcode = 'P0001', hint = 'plano_limite_produtos';
  end if;
  return new;
end $$;
drop trigger if exists plano_trava_produtos on public.loj_produtos;
create trigger plano_trava_produtos before insert on public.loj_produtos
  for each row execute function public.plano_trava_produtos();

-- 2b. Limite de pessoas na equipe (trocar o papel de quem já está não conta)
create or replace function public.plano_trava_equipe()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int;
begin
  v_max := (public.core_plano_recursos(new.empresa_id) ->> 'max_equipe')::int;
  if v_max is null then return new; end if;
  if exists (select 1 from public.core_membros where empresa_id = new.empresa_id and usuario_id = new.usuario_id) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('plano-equipe-' || new.empresa_id::text));
  select count(*) into v_n from public.core_membros where empresa_id = new.empresa_id;
  if v_n >= v_max then
    raise exception 'Seu plano permite % pessoa(s) na equipe. Fale com a gente para mudar de plano.', v_max
      using errcode = 'P0001', hint = 'plano_limite_equipe';
  end if;
  return new;
end $$;
drop trigger if exists plano_trava_equipe on public.core_membros;
create trigger plano_trava_equipe before insert on public.core_membros
  for each row execute function public.plano_trava_equipe();

-- 2c. Pedido com carrinho/Pix pelo site só nos planos com vendas online
create or replace function public.plano_trava_pedidos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.core_plano_tem(new.empresa_id, 'vendas_online') then
    raise exception 'Esta loja recebe pedidos pelo WhatsApp.' using errcode = 'P0001', hint = 'plano_sem_vendas';
  end if;
  return new;
end $$;
drop trigger if exists plano_trava_pedidos on public.loj_pedidos;
create trigger plano_trava_pedidos before insert on public.loj_pedidos
  for each row execute function public.plano_trava_pedidos();

-- 2d. Domínio próprio só no plano que tem (quem já tinha e caiu de plano mantém o valor
--     gravado, mas o domínio para de abrir a loja — ver loj_slug_do_dominio abaixo)
create or replace function public.plano_trava_dominio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.dominio is not null
     and (tg_op = 'INSERT' or new.dominio is distinct from old.dominio)
     and not public.core_plano_tem(new.empresa_id, 'dominio') then
    raise exception 'Domínio próprio faz parte do plano Empresarial.' using errcode = 'P0001', hint = 'plano_sem_dominio';
  end if;
  return new;
end $$;
drop trigger if exists plano_trava_dominio on public.loj_config;
create trigger plano_trava_dominio before insert or update on public.loj_config
  for each row execute function public.plano_trava_dominio();

create or replace function public.loj_slug_do_dominio(p_dominio text)
returns text language sql security definer stable set search_path = public as $$
  select c.slug
    from public.loj_config c
    join public.core_empresas e on e.id = c.empresa_id and e.ativo
    join public.core_empresa_modulos em on em.empresa_id = c.empresa_id and em.modulo = 'loja' and em.ativo
   where c.publicado
     and c.dominio = regexp_replace(lower(trim(p_dominio)), '^www\.', '')
     and public.core_plano_tem(c.empresa_id, 'dominio')
   limit 1;
$$;
revoke all on function public.loj_slug_do_dominio(text) from public;
grant execute on function public.loj_slug_do_dominio(text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. O SITE PÚBLICO RECEBE O QUE O PLANO LIBERA (mesma função da 012 + 'recursos')
-- ---------------------------------------------------------------------
create or replace function public.loj_publico_loja(p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.loj_config%rowtype; r jsonb;
begin
  select * into c from public.loj_config where slug = lower(trim(p_slug)) and publicado;
  if not found then return null; end if;
  if not exists (select 1 from public.core_empresas e
                   join public.core_empresa_modulos em on em.empresa_id = e.id and em.modulo = 'loja' and em.ativo
                  where e.id = c.empresa_id and e.ativo) then return null; end if;
  perform public.loj_expirar(c.empresa_id);
  r := public.core_plano_recursos(c.empresa_id);
  return jsonb_build_object(
    'loja', jsonb_build_object('id', c.empresa_id, 'slug', c.slug,
      'nome', coalesce(nullif(c.nome, ''), (select nome from public.core_empresas where id = c.empresa_id)),
      'cidade', c.cidade, 'frase', c.frase, 'whatsapp', c.whatsapp,
      'pix', coalesce(c.pix_chave, '') <> '' and (r ->> 'vendas_online')::boolean,
      'pix_desconto', c.pix_desconto, 'parcelas', c.parcelas,
      'reserva_min', c.reserva_min, 'tema', c.tema, 'versao', (select versao from public.loj_config where empresa_id = c.empresa_id),
      'recursos', jsonb_build_object('vendas_online', r -> 'vendas_online', 'banners', r -> 'banners')),
    'produtos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'categoria', p.categoria, 'nome', p.nome, 'unidade', p.unidade, 'preco', p.preco,
        'disponivel', greatest(0, p.estoque - p.reservado), 'descricao', p.descricao, 'tecnico', p.tecnico,
        'beneficios', p.beneficios, 'cuidados', p.cuidados, 'fotos', to_jsonb(p.fotos)) order by p.ordem, p.nome)
      from public.loj_produtos p where p.empresa_id = c.empresa_id and p.publicado), '[]'::jsonb),
    'obras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'titulo', o.titulo, 'tipo', o.tipo, 'local', o.local, 'area', o.area, 'prazo', o.prazo,
        'descricao', o.descricao, 'fotos', to_jsonb(o.fotos), 'videos', to_jsonb(o.videos), 'produtos', to_jsonb(o.produtos)) order by o.criado_em desc)
      from public.loj_obras o where o.empresa_id = c.empresa_id and o.publicado), '[]'::jsonb));
end $$;
revoke all on function public.loj_publico_loja(text) from public;
grant execute on function public.loj_publico_loja(text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 4. FINANCEIRO (Empresarial): contas a pagar e a receber
-- ---------------------------------------------------------------------
create table if not exists public.fin_lancamentos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.core_empresas(id) on delete cascade,
  tipo        text not null check (tipo in ('entrada','saida')),
  descricao   text not null check (length(btrim(descricao)) between 1 and 120),
  categoria   text check (categoria is null or length(categoria) <= 40),
  valor       numeric(12,2) not null check (valor > 0 and valor <= 100000000),
  vencimento  date not null default current_date,
  pago_em     date,
  forma       text check (forma is null or forma in ('pix','dinheiro','cartao','transferencia','boleto','outro')),
  obs         text check (obs is null or length(obs) <= 500),
  pedido_id   uuid unique references public.loj_pedidos(id) on delete set null,
  criado_em   timestamptz not null default now(),
  criado_por  uuid default auth.uid(),
  atualizado_em timestamptz not null default now()
);
create index if not exists fin_lancamentos_emp_idx on public.fin_lancamentos(empresa_id, vencimento);

drop trigger if exists fin_lancamentos_atualizado on public.fin_lancamentos;
create trigger fin_lancamentos_atualizado before update on public.fin_lancamentos
  for each row execute function public.core_toca_atualizado();

alter table public.fin_lancamentos enable row level security;
drop policy if exists "financeiro: equipe usa" on public.fin_lancamentos;
create policy "financeiro: equipe usa" on public.fin_lancamentos for all to authenticated
  using ((public.core_e_membro(empresa_id) and public.core_plano_tem(empresa_id, 'financeiro')) or public.core_e_admin())
  with check ((public.core_e_membro(empresa_id) and public.core_plano_tem(empresa_id, 'financeiro')) or public.core_e_admin());
grant select, insert, update, delete on public.fin_lancamentos to authenticated;
revoke all on public.fin_lancamentos from anon;

-- Venda da loja marcada como paga → entra no financeiro como entrada recebida.
-- Cancelada depois → sai do financeiro.
create or replace function public.fin_pedido_pago()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.core_plano_tem(new.empresa_id, 'financeiro') then return new; end if;
  if new.status in ('pago','separando','pronto','entregue') and (tg_op = 'INSERT' or old.status in ('aguardando','expirado','cancelado')) then
    insert into public.fin_lancamentos (empresa_id, tipo, descricao, categoria, valor, vencimento, pago_em, forma, pedido_id, criado_por)
    values (new.empresa_id, 'entrada', 'Venda no site ' || new.codigo || ' · ' || left(new.cliente_nome, 60), 'Vendas do site',
            new.total, current_date, current_date, case when new.metodo = 'cartao' then 'cartao' else 'pix' end, new.id, null)
    on conflict (pedido_id) do nothing;
  elsif new.status in ('cancelado','expirado') and tg_op = 'UPDATE' and old.status is distinct from new.status then
    delete from public.fin_lancamentos where pedido_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists fin_pedido_pago on public.loj_pedidos;
create trigger fin_pedido_pago after insert or update of status on public.loj_pedidos
  for each row execute function public.fin_pedido_pago();

-- Trazer vendas pagas que já existiam (antes do financeiro) de um período
create or replace function public.fin_importar_vendas(p_empresa uuid, p_de date, p_ate date)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not ((public.core_e_membro(p_empresa) and public.core_plano_tem(p_empresa, 'financeiro')) or public.core_e_admin()) then
    raise exception 'Controle financeiro faz parte do plano Empresarial.';
  end if;
  insert into public.fin_lancamentos (empresa_id, tipo, descricao, categoria, valor, vencimento, pago_em, forma, pedido_id)
  select p.empresa_id, 'entrada', 'Venda no site ' || p.codigo || ' · ' || left(p.cliente_nome, 60), 'Vendas do site',
         p.total, p.criado_em::date, p.criado_em::date, case when p.metodo = 'cartao' then 'cartao' else 'pix' end, p.id
    from public.loj_pedidos p
   where p.empresa_id = p_empresa and p.status in ('pago','separando','pronto','entregue')
     and p.criado_em::date between p_de and p_ate
  on conflict (pedido_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fin_importar_vendas(uuid, date, date) from public, anon;
grant execute on function public.fin_importar_vendas(uuid, date, date) to authenticated;


-- ---------------------------------------------------------------------
-- 5. RELATÓRIOS DE VENDAS (Empresarial)
-- ---------------------------------------------------------------------
create or replace function public.loj_relatorio(p_empresa uuid, p_de date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ok text[] := array['pago','separando','pronto','entregue'];
begin
  if not ((public.core_e_membro(p_empresa) and public.core_plano_tem(p_empresa, 'relatorios')) or public.core_e_admin()) then
    raise exception 'Relatórios de vendas fazem parte do plano Empresarial.';
  end if;
  if p_ate < p_de or p_ate - p_de > 400 then raise exception 'Escolha um período de até 400 dias.'; end if;
  return jsonb_build_object(
    'resumo', (select jsonb_build_object(
        'vendas', count(*) filter (where status = any(v_ok)),
        'faturamento', coalesce(sum(total) filter (where status = any(v_ok)), 0),
        'ticket', coalesce(round(avg(total) filter (where status = any(v_ok)), 2), 0),
        'pix', coalesce(sum(total) filter (where status = any(v_ok) and metodo = 'pix'), 0),
        'cartao', coalesce(sum(total) filter (where status = any(v_ok) and metodo = 'cartao'), 0),
        'cancelados', count(*) filter (where status in ('cancelado','expirado')),
        'aguardando', count(*) filter (where status = 'aguardando'),
        'clientes', count(distinct telefone) filter (where status = any(v_ok)))
      from public.loj_pedidos where empresa_id = p_empresa and criado_em::date between p_de and p_ate),
    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', d, 'vendas', n, 'total', t) order by d) from (
        select criado_em::date d, count(*) n, sum(total) t from public.loj_pedidos
         where empresa_id = p_empresa and status = any(v_ok) and criado_em::date between p_de and p_ate group by 1) x), '[]'),
    'produtos', coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'unidade', unidade, 'qtd', q, 'total', t) order by t desc) from (
        select i->>'nome' nome, i->>'unidade' unidade, sum((i->>'qtd')::numeric) q, sum(round((i->>'qtd')::numeric * (i->>'preco')::numeric, 2)) t
          from public.loj_pedidos p, jsonb_array_elements(p.itens) i
         where p.empresa_id = p_empresa and p.status = any(v_ok) and p.criado_em::date between p_de and p_ate
         group by 1, 2 order by 4 desc limit 15) x), '[]'),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'telefone', telefone, 'pedidos', n, 'total', t) order by t desc) from (
        select max(cliente_nome) nome, telefone, count(*) n, sum(total) t from public.loj_pedidos
         where empresa_id = p_empresa and status = any(v_ok) and criado_em::date between p_de and p_ate
         group by telefone order by 4 desc limit 10) x), '[]'));
end $$;
revoke all on function public.loj_relatorio(uuid, date, date) from public, anon;
grant execute on function public.loj_relatorio(uuid, date, date) to authenticated;

commit;
