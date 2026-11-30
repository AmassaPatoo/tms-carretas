-- =====================================================================
--  PLATAFORMA KE — 019: CORRIGE "permission denied for function core_plano_tem"
--  Rodar DEPOIS da 018, no SQL Editor do Supabase (colar tudo → Run).
--  Pode ser rodado de novo sem erro. Não altera nem apaga dados.
--
--  O problema: a regra de acesso (RLS) de fin_lancamentos chama
--  core_plano_tem, mas essa função foi fechada para os usuários na 017.
--  Resultado: ninguém conseguia ver nem salvar contas no Financeiro.
--
--  A correção: uma função nova, fin_pode_usar(empresa), que só responde
--  "sim" para quem é da empresa (ou administrador) E tem o Financeiro no
--  plano. Ela é liberada para os usuários; core_plano_tem continua fechada.
-- =====================================================================

begin;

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

commit;
