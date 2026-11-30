-- =====================================================================
--  PLATAFORMA KE — 016: PAGAMENTOS DAS ASSINATURAS
--  Rodar DEPOIS da 015, no SQL Editor do Supabase (colar tudo → Run).
--  Pode ser rodado de novo sem erro. Não altera nem apaga dados existentes.
--
--  • dev_pagamentos: cada mensalidade marcada como paga no Painel Dev
--      (…/dev/assinatura.html?empresa=ID): de qual mês é, quando pagou,
--      quanto, quem pagou e como.
--  • dev_empresa_opcoes ganha o responsável pelo pagamento (nome e contato).
--  Só o administrador grava. A própria empresa só consegue LER o que é dela.
-- =====================================================================

begin;

create table if not exists public.dev_pagamentos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.core_empresas(id) on delete cascade,
  referencia  date not null,                      -- início do período pago (o "mês")
  valor       numeric(10,2) not null default 0 check (valor between 0 and 100000),
  pago_em     date not null default current_date,
  pagador     text check (pagador is null or length(pagador) <= 120),
  forma       text check (forma is null or forma in ('pix','dinheiro','cartao','transferencia','boleto','outro')),
  obs         text check (obs is null or length(obs) <= 500),
  criado_em   timestamptz not null default now(),
  criado_por  uuid default auth.uid(),
  unique (empresa_id, referencia)
);
create index if not exists dev_pagamentos_empresa_idx on public.dev_pagamentos(empresa_id, referencia);

alter table public.dev_pagamentos enable row level security;
drop policy if exists "pagamentos: empresa lê" on public.dev_pagamentos;
create policy "pagamentos: empresa lê" on public.dev_pagamentos for select to authenticated
  using (public.core_e_membro(empresa_id) or public.core_e_admin());
drop policy if exists "pagamentos: admin gerencia" on public.dev_pagamentos;
create policy "pagamentos: admin gerencia" on public.dev_pagamentos for all to authenticated
  using (public.core_e_admin()) with check (public.core_e_admin());
grant select, insert, update, delete on public.dev_pagamentos to authenticated;
revoke all on public.dev_pagamentos from anon;

alter table public.dev_empresa_opcoes
  add column if not exists resp_nome    text,
  add column if not exists resp_contato text;

commit;
