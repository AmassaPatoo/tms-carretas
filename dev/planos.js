/* =====================================================================
   PAINEL DEV — PLANOS E PROMOÇÕES (compartilhado por dev.js e assinatura.js)
   • Os planos vêm de dev_planos (migração 018). Sem a migração: valores padrão.
   • Promoção geral do plano: preço promocional por X meses para quem entrar até
     uma data. Ao escolher o plano no cadastro de um cliente, ela é copiada
     para a promoção DESTE cliente, que é o que vale na cobrança.
   • Promoção do cliente (dev_empresa_opcoes.promo_valor / promo_ate):
     mensalidades com início até promo_ate saem pelo valor promocional.
===================================================================== */
window.DevPlanos = (() => {
  'use strict';
  const PADRAO = [
    { codigo: 'essencial', nome: 'Essencial', titulo: 'Presença digital', descricao: 'Ideal para pequenos comerciantes que desejam começar a vender pela internet.', valor: 59.90, implantacao: 149.90,
      itens: ['Loja virtual personalizada', 'Até 50 produtos', 'Pedidos pelo WhatsApp', 'Painel administrativo', 'Hospedagem e segurança', 'Manutenção técnica'],
      fora: ['Carrinho, Pix e controle de estoque', 'Banners que alternam', 'Relatórios, financeiro e domínio próprio'],
      max_produtos: 50, max_equipe: 1, vendas_online: false, banners: false, relatorios: false, financeiro: false, dominio: false, ordem: 1 },
    { codigo: 'profissional', nome: 'Profissional', titulo: 'Gestão de vendas', descricao: 'Para empresas que desejam profissionalizar suas vendas e organizar sua operação.', valor: 89.90, implantacao: 249.90,
      itens: ['Todos os benefícios do Essencial', 'Até 500 produtos', 'Carrinho de compras', 'Controle de estoque', 'Gerenciamento de pedidos', 'Pagamento via Pix', 'Banners promocionais', 'Até 3 pessoas no painel', 'Suporte técnico'],
      fora: ['Relatórios de vendas', 'Controle financeiro', 'Domínio próprio'],
      max_produtos: 500, max_equipe: 3, vendas_online: true, banners: true, relatorios: false, financeiro: false, dominio: false, ordem: 2 },
    { codigo: 'empresarial', nome: 'Empresarial', titulo: 'Gestão completa', descricao: 'Para empresas que precisam de maior controle comercial e administrativo.', valor: 149.90, implantacao: 399.90,
      itens: ['Todos os benefícios do Profissional', 'Catálogo ampliado', 'Controle financeiro', 'Relatórios de vendas', 'Gestão de funcionários', 'Domínio próprio .com.br', 'Suporte prioritário'],
      fora: [], max_produtos: 5000, max_equipe: null, vendas_online: true, banners: true, relatorios: true, financeiro: true, dominio: true, ordem: 3 }
  ];
  // Nomes fora da tabela: não travam nada (tudo liberado).
  const LIVRES = [['Lançamento', 79.90], ['Cortesia', 0]];
  const RECURSOS = [['vendas_online', 'Carrinho, Pix, estoque e pedidos pelo site'], ['banners', 'Banners que alternam no topo (até 6)'],
    ['relatorios', 'Relatórios de vendas'], ['financeiro', 'Controle financeiro'], ['dominio', 'Domínio próprio']];

  let lista = PADRAO.map(p => ({ ...p })), daTabela = false;
  async function carregar(db) {
    const r = await db.from('dev_planos').select('*').order('ordem');
    if (!r.error && r.data && r.data.length) { lista = r.data; daTabela = true; }
    return lista;
  }
  const hoje = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const porNome = nome => lista.find(p => p.nome.trim().toLowerCase() === String(nome || '').trim().toLowerCase()) || null;
  // promoção geral ainda aceitando gente nova?
  const promoValendo = (p, dia = hoje()) => !!(p && p.promo_ativa && p.promo_valor != null && (!p.promo_ate || dia <= p.promo_ate));
  // valor da mensalidade que começa em `ref` para o cliente `a` (linha de dev_empresa_opcoes)
  function valorDe(a, ref = hoje()) {
    if (!a) return null;
    if (a.promo_valor != null && (!a.promo_ate || ref <= a.promo_ate)) return Number(a.promo_valor);
    return a.valor != null ? Number(a.valor) : null;
  }
  const promoClienteAtiva = (a, dia = hoje()) => !!(a && a.promo_valor != null && (!a.promo_ate || dia <= a.promo_ate));

  return { PADRAO, LIVRES, RECURSOS, carregar, get lista() { return lista; }, get daTabela() { return daTabela; },
    porNome, promoValendo, valorDe, promoClienteAtiva, hoje };
})();
