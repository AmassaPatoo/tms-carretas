/* =====================================================================
   PAINEL DEV — ASSINATURA E PAGAMENTOS DE UMA EMPRESA
   Endereço: …/dev/assinatura.html?empresa=ID   (só o administrador)

   Como funciona:
   • Cada mensalidade cobre um período que começa no dia de entrada do
     cliente: entrou 28/11 → mensalidade 1 = 28/11 a 27/12, mensalidade 2 =
     28/12 a 27/01, e assim por diante.
   • Marcar uma mensalidade como paga grava em dev_pagamentos (quando pagou,
     quanto, quem e como).
   • "Pago até" = início da primeira mensalidade ainda não paga. Esse valor é
     copiado para dev_empresa_opcoes.vencimento, que o Painel Dev usa nos selos.
===================================================================== */
(() => {
  'use strict';
  const P = window.Plataforma, db = P.db, esc = P.esc;
  const $ = s => document.querySelector(s);
  const EMP = new URLSearchParams(location.search).get('empresa');
  // Planos e promoções: dev/planos.js (tabela dev_planos, migração 018).
  const DP = window.DevPlanos;
  const PLANOS = () => [...DP.lista.map(p => [p.nome, DP.promoValendo(p) ? Number(p.promo_valor) : Number(p.valor)]), ...DP.LIVRES];
  function detalhePlano(sel) {
    const livre = !DP.porNome(sel);
    return `<div class="pl-cab"><b>O que cada plano libera</b>${livre ? `<span class="ass-selo ok">${sel ? esc(sel) : 'Sem plano'}: tudo liberado</span>` : ''}</div>
      <div class="pl-grade">${DP.lista.map(b => { const on = DP.porNome(sel) === b, promo = DP.promoValendo(b); return `<div class="pl-card${on ? ' on' : ''}">
        ${on ? '<span class="pl-atual">Plano atual</span>' : promo ? `<span class="pl-atual promo">🏷️ ${esc(b.promo_nome || 'Promoção')}</span>` : ''}
        <small>${esc(b.nome.toUpperCase())}${b.titulo ? ' — ' + esc(b.titulo.toUpperCase()) : ''}</small>
        <div class="pl-preco">${promo ? `<s>${dinheiro(b.valor)}</s> ${dinheiro(b.promo_valor)}` : dinheiro(b.valor)}<span>/mês</span></div>
        ${promo ? `<p class="pl-promo-txt">${b.promo_meses ? `Por ${b.promo_meses} ${b.promo_meses === 1 ? 'mês' : 'meses'}` : 'Enquanto durar a assinatura'}${b.promo_ate ? `, para quem entrar até ${dataBR(b.promo_ate)}` : ''}.</p>` : ''}
        ${b.descricao ? `<p>${esc(b.descricao)}</p>` : ''}
        <ul>${(b.itens || []).map(i => `<li>${esc(i)}</li>`).join('')}${(b.fora || []).map(i => `<li class="nao">${esc(i)}</li>`).join('')}</ul>
        <div class="pl-impl">Implantação: ${promo && b.promo_implantacao != null ? `<s>${dinheiro(b.implantacao)}</s> ` : ''}<b>${dinheiro(promo && b.promo_implantacao != null ? b.promo_implantacao : b.implantacao)}</b></div></div>`; }).join('')}</div>
      <p class="sub" style="font-size:12px;margin:6px 0 0">Outros nomes (Lançamento, Cortesia) ou sem plano = tudo liberado. Os planos e as promoções gerais são editados na página inicial do Painel Dev. A mudança de plano vale na hora, depois de <b>Salvar cadastro</b>; nada é apagado ao descer de plano.</p>`;
  }
  const FORMAS = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', transferencia: 'Transferência', boleto: 'Boleto', outro: 'Outro' };
  const AVISO_DIAS = 7;
  const st = { emp: null, ass: {}, pags: [] };

  /* ---------------- utilidades ---------------- */
  let tt;
  function toast(m, ms = 3800) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms); }
  function traduz(m) {
    m = String(m || '');
    if (/dev_pagamentos|resp_nome|resp_contato/.test(m) && /does not exist|não existe|schema cache|column|coluna/i.test(m)) return 'Rode a migração 016_pagamentos.sql no Supabase primeiro.';
    if (/plano|vencimento|inicio|valor/.test(m) && /column|coluna|schema cache/i.test(m)) return 'Rode a migração 015_assinaturas.sql no Supabase primeiro.';
    if (/duplicate key|dev_pagamentos_empresa_id_referencia_key/i.test(m)) return 'Esta mensalidade já está marcada como paga.';
    if (/row-level security|permission denied/i.test(m)) return 'Sem permissão para isso.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com a internet.';
    return m;
  }
  function erro(e) { console.error(e); toast(traduz(e && e.message || e), 6500); }
  function ok(r) { if (r.error) throw r.error; return r.data; }
  function modal(html) { $('#modal-corpo').innerHTML = html; $('#modal').showModal(); }
  function fecharModal() { $('#modal').close(); $('#modal-corpo').innerHTML = ''; }
  const dados = f => Object.fromEntries(new FormData(f).entries());
  async function ocupado(btn, fn) { if (btn) btn.disabled = true; try { return await fn(); } finally { if (btn) btn.disabled = false; } }

  const hojeISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const dataBR = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—';
  const diasAte = iso => Math.round((new Date(iso + 'T00:00:00') - new Date(hojeISO() + 'T00:00:00')) / 864e5);
  const dinheiro = n => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const valorBR = n => n == null || n === '' ? '' : Number(n).toFixed(2).replace('.', ',');
  const lerValor = s => { s = String(s || '').trim(); if (!s) return null; const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : /^[1-9]\d{0,2}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s); return n >= 0 ? Math.round(n * 100) / 100 : NaN; };
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesAno = iso => { const [a, m] = iso.split('-'); return MESES[+m - 1] + '/' + a; };
  function somaMeses(iso, n) {
    const [a, m, d] = iso.split('-').map(Number); const alvo = new Date(a, m - 1 + n, 1);
    const ult = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
    alvo.setDate(Math.min(d, ult));
    return `${alvo.getFullYear()}-${String(alvo.getMonth() + 1).padStart(2, '0')}-${String(alvo.getDate()).padStart(2, '0')}`;
  }
  const menosUmDia = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };

  /* ---------------- agenda de mensalidades ---------------- */
  const inicio = () => st.ass.inicio || String(st.emp.criado_em || '').slice(0, 10) || hojeISO();
  const mensal = (ref) => DP.valorDe(st.ass, ref);   // já considera a promoção do cliente
  function agenda() {
    const ini = inicio(), hoje = hojeISO(), pagos = new Map(st.pags.map(p => [p.referencia, p]));
    const linhas = [];
    // mostra todas as mensalidades até hoje, mais a próxima; e no mínimo até a última paga + 1
    const ultimaPaga = st.pags.reduce((m, p) => p.referencia > m ? p.referencia : m, '');
    for (let k = 0; k < 600; k++) {
      const ref = somaMeses(ini, k), fim = menosUmDia(somaMeses(ini, k + 1));
      linhas.push({ k: k + 1, ref, fim, pag: pagos.get(ref) || null }); pagos.delete(ref);
      if (ref > hoje && ref > ultimaPaga) break;
    }
    // pagamentos que não batem com a agenda (ex.: data de entrada foi mudada depois)
    const soltos = [...pagos.values()].map(p => ({ k: null, ref: p.referencia, fim: null, pag: p }));
    return { linhas, soltos };
  }
  // pago até = início da primeira mensalidade sem pagamento
  function pagoAte() {
    const ini = inicio(), pagos = new Set(st.pags.map(p => p.referencia));
    for (let k = 0; k < 600; k++) { const ref = somaMeses(ini, k); if (!pagos.has(ref)) return ref; }
    return null;
  }
  function situacaoLinha(l) {
    if (l.pag) return { cls: 'ok', txt: 'Pago' };
    const d = diasAte(l.ref);
    if (d < 0) return { cls: 'venc', txt: `Atrasado ${-d} dia${d === -1 ? '' : 's'}` };
    if (d === 0) return { cls: 'aviso', txt: 'Vence hoje' };
    if (d <= AVISO_DIAS) return { cls: 'aviso', txt: `Vence em ${d} dia${d === 1 ? '' : 's'}` };
    return { cls: 'sem', txt: `A vencer (${dataBR(l.ref)})` };
  }
  function situacaoGeral(ate) {
    const d = diasAte(ate);
    if (d < 0) return { cls: 'venc', txt: `Vencida há ${-d} dia${d === -1 ? '' : 's'}` };
    if (d === 0) return { cls: 'aviso', txt: 'Vence hoje' };
    if (d <= AVISO_DIAS) return { cls: 'aviso', txt: `Vence em ${d} dia${d === 1 ? '' : 's'}` };
    return { cls: 'ok', txt: `Em dia · faltam ${d} dias` };
  }

  /* ---------------- carregar ---------------- */
  async function carregar() {
    const [emp, ass, pags] = await Promise.all([
      db.from('core_empresas').select('*').eq('id', EMP).maybeSingle().then(ok),
      db.from('dev_empresa_opcoes').select('*').eq('empresa_id', EMP).maybeSingle().then(ok),
      db.from('dev_pagamentos').select('*').eq('empresa_id', EMP).order('referencia').then(ok),
      DP.carregar(db)
    ]);
    if (!emp) { $('#conteudo').innerHTML = '<div class="card vazio">Empresa não encontrada.<div class="acoes" style="justify-content:center;margin-top:14px"><a class="btn" href="./">Voltar ao Painel Dev</a></div></div>'; return; }
    st.emp = emp; st.ass = ass || {}; st.pags = pags || [];
    document.title = emp.nome + ' · Assinatura';
    $('#tt').textContent = emp.nome;
    render();
  }

  // mantém o "Pago até" do Painel Dev igual ao que os pagamentos dizem
  async function sincronizarVencimento() {
    const venc = pagoAte(), ini = inicio();
    if (st.ass.vencimento === venc && st.ass.inicio === ini) return;
    await salvarOpcoes({ vencimento: venc, inicio: ini });
  }
  async function salvarOpcoes(campos) {
    const a = st.ass;
    const row = { empresa_id: EMP, plano: a.plano ?? null, valor: a.valor ?? null, inicio: a.inicio ?? null, vencimento: a.vencimento ?? null, obs: a.obs ?? null,
      ...('resp_nome' in a ? { resp_nome: a.resp_nome, resp_contato: a.resp_contato } : {}), ...campos, atualizado_em: new Date().toISOString() };
    st.ass = ok(await db.from('dev_empresa_opcoes').upsert(row).select().single());
  }

  /* ---------------- tela ---------------- */
  function render() {
    const ate = pagoAte(), s = situacaoGeral(ate), a = st.ass, { linhas, soltos } = agenda();
    const total = st.pags.reduce((t, p) => t + (Number(p.valor) || 0), 0);
    const ultimo = [...st.pags].sort((x, y) => (y.pago_em || '').localeCompare(x.pago_em || ''))[0];
    const planoSel = a.plano || '', temNaLista = !planoSel || PLANOS().some(([n]) => n === planoSel);
    $('#conteudo').innerHTML = `
      <div class="card">
        <div class="ass-topo">
          <div><span class="ass-selo grande ${s.cls}">${esc(s.txt)}</span>
            <p class="ass-ate">Pago até <b>${dataBR(ate)}</b></p></div>
          <div class="dev-nums" style="margin:0">
            <span><b>${esc(a.plano || 'Sem plano')}</b>${mensal() != null ? ' · ' + (DP.promoClienteAtiva(a) && a.valor != null && mensal() !== Number(a.valor) ? `<s>${dinheiro(a.valor)}</s> ` : '') + dinheiro(mensal()) + '/mês' : ''}</span>
            ${DP.promoClienteAtiva(a) ? `<span class="ass-n aviso">🏷️ Promoção${a.promo_obs ? ' ' + esc(a.promo_obs) : ''}: <b>${dinheiro(a.promo_valor)}</b>${a.promo_ate ? ' até ' + dataBR(a.promo_ate) : ''}</span>` : ''}
            ${a.implantacao != null ? `<span>Implantação <b>${dinheiro(a.implantacao)}</b></span>` : ''}
            <span>Cliente desde <b>${dataBR(inicio())}</b></span>
            <span><b>${st.pags.length}</b> mensalidade${st.pags.length === 1 ? '' : 's'} paga${st.pags.length === 1 ? '' : 's'}</span>
            <span><b>${dinheiro(total)}</b> recebidos</span>
            ${ultimo ? `<span>Último pagamento <b>${dataBR(ultimo.pago_em)}</b>${ultimo.pagador ? ' · ' + esc(ultimo.pagador) : ''}</span>` : ''}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="dev-sec" style="margin-top:0"><h2>🗓️ Mensalidades</h2></div>
        <p class="sub" style="font-size:12.5px;margin-bottom:8px">Cada mensalidade começa no dia de entrada (${dataBR(inicio())}). Toque em <b>Marcar como pago</b> quando o cliente pagar.</p>
        <div class="pg-lista">
          ${linhas.slice().reverse().map(linhaHTML).join('')}
          ${soltos.length ? `<h3 class="pg-solto">Pagamentos fora da agenda <small>(a data de entrada foi alterada depois)</small></h3>${soltos.map(linhaHTML).join('')}` : ''}
        </div>
      </div>

      <div class="card">
        <div class="dev-sec" style="margin-top:0"><h2>📋 Cadastro da assinatura</h2></div>
        <form id="fAss" class="ass-form">
          <label>Plano<select name="plano" id="selPlano">
            <option value="">— escolha —</option>
            ${PLANOS().map(([n, v]) => `<option value="${esc(n)}" data-valor="${v}"${planoSel === n ? ' selected' : ''}>${esc(n)} · ${dinheiro(v)}</option>`).join('')}
            ${temNaLista ? '' : `<option value="${esc(planoSel)}" selected>${esc(planoSel)}</option>`}
          </select></label>
          <label>Mensalidade normal (R$)<input name="valor" inputmode="decimal" value="${valorBR(a.valor)}" placeholder="79,90"></label>
          <label>Implantação cobrada (R$)<input name="implantacao" inputmode="decimal" value="${valorBR(a.implantacao)}" placeholder="149,90"></label>
          <label>Cliente desde<input name="inicio" type="date" required value="${esc(inicio())}"></label>
          <label>Responsável pelo pagamento<input name="resp_nome" maxlength="120" value="${esc(a.resp_nome || '')}" placeholder="Nome de quem paga"></label>
          <label>Contato do responsável<input name="resp_contato" maxlength="120" value="${esc(a.resp_contato || '')}" placeholder="(92) 99999-9999"></label>
          <fieldset class="full pl-promo-box"><legend>🏷️ Promoção só deste cliente</legend>
            <div class="ass-form">
              <label>Mensalidade promocional (R$)<input name="promo_valor" inputmode="decimal" value="${valorBR(a.promo_valor)}" placeholder="vazio = sem promoção"></label>
              <label>Vale para mensalidades até<input name="promo_ate" type="date" value="${esc(a.promo_ate || '')}"></label>
              <label class="span2">Motivo<input name="promo_obs" maxlength="200" value="${esc(a.promo_obs || '')}" placeholder="Ex.: Black Friday, indicação, cliente antigo"></label>
            </div>
            <p class="sub" style="font-size:12px;margin:6px 0 0">As mensalidades que começam até essa data saem pelo valor promocional; depois volta a "Mensalidade normal". Data vazia = promoção sem fim. Para encerrar, apague o valor promocional.</p>
          </fieldset>
          <div class="full pl-det" id="planoDet">${detalhePlano(planoSel)}</div>
          <label class="full">Anotação<input name="obs" maxlength="500" value="${esc(a.obs || '')}" placeholder="Ex.: paga no Pix todo dia 10; implantação R$ 150 paga em 30/11"></label>
          <p class="sub full" style="margin:0;font-size:12.5px">Mudar "Cliente desde" muda as datas das mensalidades. Pagamentos já marcados ficam guardados e aparecem em "fora da agenda".</p>
          <div class="dev-acoes full"><button class="btn sm auto pri">Salvar cadastro</button></div>
        </form>
      </div>`;
  }

  function linhaHTML(l) {
    const s = situacaoLinha(l), p = l.pag;
    const periodo = l.k ? `Mensalidade ${l.k} · ${mesAno(l.ref)}` : `Referência ${dataBR(l.ref)}`;
    return `<div class="pg-linha ${s.cls}" data-ref="${l.ref}">
      <div class="pg-quando"><b>${esc(periodo)}</b><small>${l.fim ? `${dataBR(l.ref)} a ${dataBR(l.fim)}` : ''}</small></div>
      <div class="pg-info">
        <span class="ass-selo ${s.cls}">${esc(s.txt)}</span>
        ${!p && mensal(l.ref) != null ? `<small>${dinheiro(mensal(l.ref))}${st.ass.promo_valor != null && mensal(l.ref) === Number(st.ass.promo_valor) && st.ass.promo_valor !== st.ass.valor ? ' · 🏷️ promoção' : ''}</small>` : ''}
        ${p ? `<small>Pago em <b>${dataBR(p.pago_em)}</b> · ${dinheiro(p.valor)}${p.forma ? ' · ' + esc(FORMAS[p.forma] || p.forma) : ''}${p.pagador ? ' · por <b>' + esc(p.pagador) + '</b>' : ''}${p.obs ? '<br>' + esc(p.obs) : ''}</small>` : ''}
      </div>
      <div class="pg-acoes">
        ${p ? `<button class="btn sm auto" data-act="editar" data-id="${p.id}">Editar</button><button class="btn sm auto perigo" data-act="desfazer" data-id="${p.id}">Desfazer</button>`
            : `<button class="btn sm auto pri" data-act="pagar" data-ref="${l.ref}">✓ Marcar como pago</button>`}
      </div>
    </div>`;
  }

  function formPagamento(ref, p) {
    const ult = [...st.pags].sort((x, y) => (y.pago_em || '').localeCompare(x.pago_em || ''))[0] || {};
    const v = p ? p.valor : (mensal(ref) ?? ult.valor ?? '');
    const forma = p ? p.forma : (ult.forma || 'pix');
    const quem = p ? p.pagador : (st.ass.resp_nome || ult.pagador || '');
    const pendentesAntes = !p ? agenda().linhas.filter(l => !l.pag && l.ref < ref).length : 0;
    modal(`<h3>${p ? 'Editar pagamento' : 'Marcar como pago'} — ${esc(mesAno(ref))}</h3>
      <p class="sub" style="font-size:13px">Mensalidade de ${dataBR(ref)} a ${dataBR(menosUmDia(somaMeses(ref, 1)))}.</p>
      <form id="fPag" class="form-grid">
        <label>Pago em<input name="pago_em" type="date" required value="${esc(p ? p.pago_em : hojeISO())}"></label>
        <label>Valor (R$)<input name="valor" inputmode="decimal" required value="${valorBR(v)}"></label>
        <label>Quem pagou<input name="pagador" maxlength="120" value="${esc(quem || '')}" placeholder="Nome"></label>
        <label>Forma<select name="forma">${Object.entries(FORMAS).map(([k, n]) => `<option value="${k}"${forma === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="full">Observação<input name="obs" maxlength="500" value="${esc(p ? p.obs || '' : '')}" placeholder="Ex.: comprovante no WhatsApp"></label>
        ${pendentesAntes ? `<label class="full" style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="anteriores" style="width:20px;height:20px;margin:0"> Marcar também as ${pendentesAntes} mensalidade${pendentesAntes === 1 ? '' : 's'} anterior${pendentesAntes === 1 ? '' : 'es'} em aberto (mesmos dados)</label>` : ''}
        <div class="acoes full"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn pri" style="width:auto">${p ? 'Salvar' : '✓ Confirmar pagamento'}</button></div>
      </form>`);
    $('#fPag').onsubmit = async ev => {
      ev.preventDefault(); const f = dados(ev.target), valor = lerValor(f.valor);
      if (valor == null || Number.isNaN(valor)) return toast('Valor inválido. Ex.: 79,90');
      const base = { empresa_id: EMP, valor, pago_em: f.pago_em, pagador: f.pagador.trim() || null, forma: f.forma || null, obs: f.obs.trim() || null };
      await ocupado(ev.submitter, async () => {
        try {
          if (p) ok(await db.from('dev_pagamentos').update(base).eq('id', p.id));
          else {
            const refs = [ref, ...(f.anteriores ? agenda().linhas.filter(l => !l.pag && l.ref < ref).map(l => l.ref) : [])];
            ok(await db.from('dev_pagamentos').insert(refs.map(r => ({ ...base, referencia: r }))));
          }
          fecharModal(); await recarregarESincronizar();
          toast(p ? 'Pagamento atualizado.' : `✓ Pago. Agora está pago até ${dataBR(pagoAte())}.`);
        } catch (e) { erro(e); }
      });
    };
  }

  async function recarregarESincronizar() {
    st.pags = ok(await db.from('dev_pagamentos').select('*').eq('empresa_id', EMP).order('referencia')) || [];
    await sincronizarVencimento(); render();
  }

  /* ---------------- ações ---------------- */
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    try {
      if (b.dataset.act === 'pagar') return formPagamento(b.dataset.ref);
      const p = st.pags.find(x => x.id === b.dataset.id); if (!p) return;
      if (b.dataset.act === 'editar') return formPagamento(p.referencia, p);
      if (b.dataset.act === 'desfazer') {
        if (!confirm(`Desmarcar o pagamento de ${mesAno(p.referencia)} (${dinheiro(p.valor)}, pago em ${dataBR(p.pago_em)})?`)) return;
        await ocupado(b, async () => { ok(await db.from('dev_pagamentos').delete().eq('id', p.id)); await recarregarESincronizar(); toast('Pagamento desmarcado.'); });
      }
    } catch (e) { erro(e); }
  });
  document.addEventListener('change', ev => {
    if (ev.target.id !== 'selPlano') return;
    const fm = ev.target.form.elements, pl = DP.porNome(ev.target.value), o = ev.target.selectedOptions[0];
    if (pl) {
      fm.valor.value = valorBR(pl.valor);
      fm.implantacao.value = valorBR(DP.promoValendo(pl) && pl.promo_implantacao != null ? pl.promo_implantacao : pl.implantacao);
      if (DP.promoValendo(pl)) {
        fm.promo_valor.value = valorBR(pl.promo_valor);
        fm.promo_ate.value = pl.promo_meses ? menosUmDia(somaMeses(fm.inicio.value || hojeISO(), pl.promo_meses)) : '';
        fm.promo_obs.value = pl.promo_nome || 'Promoção';
        toast(`Promoção "${pl.promo_nome || 'do plano'}" aplicada a este cliente. Confira e salve.`, 5000);
      }
    } else if (o && o.dataset.valor != null) fm.valor.value = valorBR(o.dataset.valor);
    $('#planoDet').innerHTML = detalhePlano(ev.target.value);
  });
  document.addEventListener('submit', async ev => {
    if (ev.target.id !== 'fAss') return;
    ev.preventDefault(); const f = dados(ev.target), valor = lerValor(f.valor);
    if (Number.isNaN(valor)) return toast('Mensalidade inválida. Ex.: 79,90');
    if (f.inicio !== inicio() && st.pags.length && !confirm('Mudar a data de entrada muda as datas de todas as mensalidades. Continuar?')) return;
    await ocupado(ev.submitter, async () => {
      try {
        const pv = lerValor(f.promo_valor), imp = lerValor(f.implantacao);
        if (Number.isNaN(pv) || Number.isNaN(imp)) throw new Error('Confira a mensalidade promocional e a implantação. Ex.: 39,90');
        const campos = { plano: f.plano || null, valor, inicio: f.inicio, obs: f.obs.trim() || null };
        const promo = { promo_valor: pv, promo_ate: pv == null ? null : (f.promo_ate || null), promo_obs: pv == null ? null : (f.promo_obs.trim() || null), implantacao: imp };
        const resp = { resp_nome: f.resp_nome.trim() || null, resp_contato: f.resp_contato.trim() || null };
        try { await salvarOpcoes({ ...campos, ...resp, ...promo }); }
        catch (e) {
          if (/promo_|implantacao/.test(e.message || '')) { await salvarOpcoes({ ...campos, ...resp }); toast('Salvo, menos a promoção e a implantação: rode a migração 018_planos_editaveis.sql.', 7000); }
          else if (/resp_nome|resp_contato/.test(e.message || '')) { await salvarOpcoes(campos); toast('Salvo, menos o responsável: rode a migração 016_pagamentos.sql.', 6500); } else throw e; }
        await sincronizarVencimento(); render(); toast('Cadastro salvo.');
      } catch (e) { erro(e); }
    });
  });
  $('#modal').addEventListener('click', e => { if (e.target.closest('[data-fechar]') || e.target.id === 'modal') fecharModal(); });

  /* ---------------- início ---------------- */
  (async () => {
    try {
      if (!EMP) { location.replace('./'); return; }
      const u = await P.usuario();
      if (!u) { location.replace(P.raiz + 'index.html?voltar=' + encodeURIComponent(location.href)); return; }
      if (!(await P.souAdmin())) { $('#conteudo').innerHTML = '<div class="card vazio">Esta área é só do administrador da plataforma.</div>'; return; }
      await carregar();
    } catch (e) {
      erro(e);
      $('#conteudo').innerHTML = `<div class="card vazio">${esc(traduz(e && e.message || e))}<div class="acoes" style="justify-content:center;margin-top:14px"><a class="btn" href="./">Voltar ao Painel Dev</a></div></div>`;
    }
  })();
})();
