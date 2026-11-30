-- =====================================================================
--  PLATAFORMA KE — 018: PLANOS EDITÁVEIS E PROMOÇÕES
--  Rodar DEPOIS da 017, no SQL Editor do Supabase (colar tudo → Run).
--  Pode ser rodado de novo sem erro. Não altera nem apaga dados existentes
--  (os planos só são criados se ainda não existirem).
--
--  • dev_planos: Essencial, Profissional e Empresarial editáveis no Painel Dev
--      preço, implantação, textos, benefícios, limites e recursos liberados,
--      e uma PROMOÇÃO GERAL por plano (preço promocional por X meses para
--      quem entrar até uma data).
--  • dev_empresa_opcoes ganha a PROMOÇÃO SÓ DESTE CLIENTE
--      (mensalidade promocional até uma data, motivo) e o valor da implantação.
--  • core_plano_recursos passa a ler os limites e recursos de dev_planos.
-- =====================================================================

begin;

create table if not exists public.dev_planos (
  codigo        text primary key check (codigo in ('essencial','profissional','empresarial')),
  nome          text not null check (length(btrim(nome)) between 1 and 40),
  titulo        text check (titulo is null or length(titulo) <= 60),
  descricao     text check (descricao is null or length(descricao) <= 300),
  valor         numeric(10,2) not null default 0 check (valor between 0 and 100000),
  implantacao   numeric(10,2) not null default 0 check (implantacao between 0 and 100000),
  itens         text[] not null default '{}',
  fora          text[] not null default '{}',
  max_produtos  int check (max_produtos is null or max_produtos between 1 and 1000000),
  max_equipe    int check (max_equipe is null or max_equipe between 1 and 10000),
  vendas_online boolean not null default true,
  banners       boolean not null default true,
  relatorios    boolean not null default false,
  financeiro    boolean not null default false,
  dominio       boolean not null default false,
  ordem         int not null default 0,
  -- promoção geral do plano
  promo_ativa        boolean not null default false,
  promo_nome         text check (promo_nome is null or length(promo_nome) <= 60),
  promo_valor        numeric(10,2) check (promo_valor is null or promo_valor between 0 and 100000),
  promo_implantacao  numeric(10,2) check (promo_implantacao is null or promo_implantacao between 0 and 100000),
  promo_meses        int check (promo_meses is null or promo_meses between 1 and 120),
  promo_ate          date,   -- vale para quem ENTRAR até esta data
  atualizado_em timestamptz not null default now()
);

insert into public.dev_planos (codigo, nome, titulo, descricao, valor, implantacao, itens, fora,
  max_produtos, max_equipe, vendas_online, banners, relatorios, financeiro, dominio, ordem) values
 ('essencial', 'Essencial', 'Presença digital', 'Ideal para pequenos comerciantes que desejam começar a vender pela internet.', 59.90, 149.90,
  array['Loja virtual personalizada','Até 50 produtos','Pedidos pelo WhatsApp','Painel administrativo','Hospedagem e segurança','Manutenção técnica'],
  array['Carrinho, Pix e controle de estoque','Banners que alternam','Relatórios, financeiro e domínio próprio'],
  50, 1, false, false, false, false, false, 1),
 ('profissional', 'Profissional', 'Gestão de vendas', 'Para empresas que desejam profissionalizar suas vendas e organizar sua operação.', 89.90, 249.90,
  array['Todos os benefícios do Essencial','Até 500 produtos','Carrinho de compras','Controle de estoque','Gerenciamento de pedidos','Pagamento via Pix','Banners promocionais','Até 3 pessoas no painel','Suporte técnico'],
  array['Relatórios de vendas','Controle financeiro','Domínio próprio'],
  500, 3, true, true, false, false, false, 2),
 ('empresarial', 'Empresarial', 'Gestão completa', 'Para empresas que precisam de maior controle comercial e administrativo.', 149.90, 399.90,
  array['Todos os benefícios do Profissional','Catálogo ampliado','Controle financeiro','Relatórios de vendas','Gestão de funcionários','Domínio próprio .com.br','Suporte prioritário'],
  array[]::text[],
  5000, null, true, true, true, true, true, 3)
on conflict (codigo) do nothing;

drop trigger if exists dev_planos_atualizado on public.dev_planos;
create trigger dev_planos_atualizado before update on public.dev_planos
  for each row execute function public.core_toca_atualizado();

alter table public.dev_planos enable row level security;
drop policy if exists "planos: logados leem" on public.dev_planos;
create policy "planos: logados leem" on public.dev_planos for select to authenticated using (true);
drop policy if exists "planos: admin gerencia" on public.dev_planos;
create policy "planos: admin gerencia" on public.dev_planos for all to authenticated
  using (public.core_e_admin()) with check (public.core_e_admin());
grant select, insert, update, delete on public.dev_planos to authenticated;
revoke all on public.dev_planos from anon;

-- Promoção só deste cliente + implantação cobrada
alter table public.dev_empresa_opcoes
  add column if not exists promo_valor  numeric(10,2),
  add column if not exists promo_ate    date,
  add column if not exists promo_obs    text,
  add column if not exists implantacao  numeric(10,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'dev_opcoes_promo_ok') then
    alter table public.dev_empresa_opcoes add constraint dev_opcoes_promo_ok check (
      (promo_valor is null or promo_valor between 0 and 100000)
      and (implantacao is null or implantacao between 0 and 100000)
      and (promo_obs is null or length(promo_obs) <= 200));
  end if;
end $$;

-- O plano do cliente é reconhecido pelo nome atual do plano (se você renomear) ou pelo nome original
create or replace function public.core_plano_codigo(p_empresa uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select dp.codigo from public.dev_planos dp
      where lower(btrim(dp.nome)) = lower(btrim(o.plano)) limit 1),
    case
      when n like 'essencial%'    then 'essencial'
      when n like 'profissional%' then 'profissional'
      when n like 'empresarial%'  then 'empresarial'
      else 'completo' end)
  from (select (select plano from public.dev_empresa_opcoes where empresa_id = p_empresa) as plano) o,
       lateral (select translate(lower(btrim(coalesce(o.plano, ''))), 'áàâãéêíóôõúç', 'aaaaeeiooouc') as n) x;
$$;
revoke all on function public.core_plano_codigo(uuid) from public, anon;

-- Recursos do plano agora vêm da tabela (se a linha sumir, vale o padrão da 017)
create or replace function public.core_plano_recursos(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cod text := public.core_plano_codigo(p_empresa); p public.dev_planos%rowtype;
begin
  if v_cod <> 'completo' then
    select * into p from public.dev_planos where codigo = v_cod;
    if found then
      return jsonb_build_object('plano', p.codigo, 'nome', p.nome,
        'max_produtos', p.max_produtos, 'max_equipe', p.max_equipe, 'vendas_online', p.vendas_online,
        'banners', p.banners, 'relatorios', p.relatorios, 'financeiro', p.financeiro, 'dominio', p.dominio);
    end if;
  end if;
  return case v_cod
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
end $$;
revoke all on function public.core_plano_recursos(uuid) from public, anon;

commit;
