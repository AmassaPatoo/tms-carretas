-- =====================================================================
--  PLATAFORMA KE — 015: ASSINATURAS DAS EMPRESAS
--  Rodar DEPOIS da 014, no SQL Editor do Supabase (colar tudo → Run).
--  Pode ser rodado de novo sem erro. Não altera nem apaga dados existentes.
--
--  Controle de quem paga a plataforma, editado só no Painel Dev (…/dev/):
--    plano       → nome do plano (Essencial, Profissional, Empresarial…)
--    valor       → mensalidade em R$
--    inicio      → quando a empresa entrou (cliente desde)
--    vencimento  → até quando está pago
--    obs         → anotação livre (forma de pagamento, combinado etc.)
--  Fica em dev_empresa_opcoes: a empresa só LÊ; quem muda é o administrador.
-- =====================================================================

begin;

alter table public.dev_empresa_opcoes
  add column if not exists plano      text,
  add column if not exists valor      numeric(10,2),
  add column if not exists inicio     date,
  add column if not exists vencimento date,
  add column if not exists obs        text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'dev_opcoes_assinatura_ok') then
    alter table public.dev_empresa_opcoes add constraint dev_opcoes_assinatura_ok check (
      (plano is null or length(plano) <= 40)
      and (valor is null or valor between 0 and 100000)
      and (obs is null or length(obs) <= 500)
      and (inicio is null or vencimento is null or vencimento >= inicio));
  end if;
end $$;

commit;
