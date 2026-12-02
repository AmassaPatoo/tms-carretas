/* =====================================================================
   PLATAFORMA KE — núcleo compartilhado
   Usado pela tela principal e por todos os módulos (modulos/<nome>/).
   Carregue antes: vendor/supabase.js e config.js
===================================================================== */
window.Plataforma = (() => {
  'use strict';
  const script = document.currentScript;
  const raiz = script ? script.src.replace(/core\/plataforma\.js(\?.*)?$/, '') : './';
  const cfg = window.PLAT_CONFIG || window.TMS_CONFIG || {};
  if (!window.supabase) throw new Error('Biblioteca do Supabase não carregou.');
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) throw new Error('Configure o arquivo config.js com a URL e a chave pública do Supabase.');

  const db = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  const LS_EMPRESA = 'plat_empresa';

  async function usuario() {
    const { data: { session } } = await db.auth.getSession();
    return session ? session.user : null;
  }
  function empresaAtual() {
    const p = new URL(location.href).searchParams.get('empresa');
    try { return p || localStorage.getItem(LS_EMPRESA); } catch (e) { return p; }
  }
  function definirEmpresa(id) { try { localStorage.setItem(LS_EMPRESA, id); } catch (e) {} }

  async function rpc(nome, args) {
    const { data, error } = await db.rpc(nome, args);
    if (error) throw error;
    return data;
  }
  const acessos = () => rpc('core_meus_acessos').then(d => d || []);
  const souAdmin = () => rpc('core_e_admin').then(Boolean).catch(() => false);

  /* Para páginas de módulo: confere login, empresa e se o módulo está liberado.
     Devolve { db, usuario, empresa:{empresa_id, empresa_nome, papel, modulos}, admin, raiz }
     ou redireciona para a tela principal. */
  async function exigirModulo(codigo) {
    const u = await usuario();
    if (!u) { location.replace(raiz + 'index.html?voltar=' + encodeURIComponent(location.href)); return null; }
    const [lista, admin] = await Promise.all([acessos(), souAdmin()]);
    const id = empresaAtual();
    let e = lista.find(x => x.empresa_id === id) || (lista.length === 1 && !id ? lista[0] : null);
    if (!e && admin && id) {
      const { data } = await db.from('core_empresas').select('id,nome').eq('id', id).maybeSingle();
      const { data: mods } = await db.from('core_empresa_modulos').select('modulo').eq('empresa_id', id).eq('ativo', true);
      if (data) e = { empresa_id: data.id, empresa_nome: data.nome, papel: 'admin', modulos: (mods || []).map(m => m.modulo) };
    }
    if (!e || !(e.modulos || []).includes(codigo)) {
      location.replace(raiz + 'index.html?aviso=' + encodeURIComponent('Este sistema não está liberado para a empresa escolhida.'));
      return null;
    }
    definirEmpresa(e.empresa_id);
    planoPremium(e, codigo, u);
    return { db, usuario: u, empresa: e, admin, raiz };
  }

  /* ---------- Tema do plano Empresarial ----------
     • Empresarial: tema dourado ou claro, com animações ligadas ou desligadas,
       à escolha de cada pessoa (guardado no aparelho e na conta, vale em todos).
     • Essencial / Profissional: botão "Ver tema Empresarial" mostra uma prévia.
     • Vibração só em ação importante (salvar, recebi, paguei, publicar no site…).
     Estilos em core/premium.css. */
  const LS_PLANO = 'plat_premium_', LS_PREF = 'plat_tema_pref';
  const TEMA = { plano: null, empresa: '', modulo: '', previa: false, pref: { tema: 'dourado', anim: true }, ouvindo: false };

  function planoPremium(e, codigo, u) {
    TEMA.empresa = e.empresa_nome || ''; TEMA.modulo = codigo;
    document.documentElement.dataset.prMod = codigo;
    try { const p = JSON.parse(localStorage.getItem(LS_PREF) || 'null'); if (p) TEMA.pref = { ...TEMA.pref, ...p }; } catch (x) {}
    const md = (u && u.user_metadata) || {};
    if (md.ke_tema === 'dourado' || md.ke_tema === 'claro') TEMA.pref.tema = md.ke_tema;
    if (typeof md.ke_anim === 'boolean') TEMA.pref.anim = md.ke_anim;
    carregarCssTema();
    try { if (localStorage.getItem(LS_PLANO + e.empresa_id) === '1') { TEMA.plano = 'empresarial'; aplicarTema(); } } catch (x) {}
    rpc('core_meu_plano', { p_empresa: e.empresa_id }).then(pl => {
      TEMA.plano = (pl && pl.plano) || 'completo';
      try { TEMA.plano === 'empresarial' ? localStorage.setItem(LS_PLANO + e.empresa_id, '1') : localStorage.removeItem(LS_PLANO + e.empresa_id); } catch (x) {}
      aplicarTema();
    }).catch(() => {});
  }
  function carregarCssTema() {
    if (document.getElementById('pr-css')) return;
    const l = document.createElement('link');
    l.id = 'pr-css'; l.rel = 'stylesheet'; l.href = raiz + 'core/premium.css';
    document.head.appendChild(l);
  }
  const semMovimento = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const ehEmpresarial = () => TEMA.plano === 'empresarial';
  const podePrevia = () => TEMA.plano === 'essencial' || TEMA.plano === 'profissional';

  function aplicarTema() {
    const h = document.documentElement, ativo = ehEmpresarial() || TEMA.previa;
    const escuro = ativo && (TEMA.previa || TEMA.pref.tema === 'dourado');
    const anim = ativo && (TEMA.previa || TEMA.pref.anim) && !semMovimento();
    h.classList.toggle('premium', ativo);
    h.classList.toggle('premium-tema', escuro);
    h.classList.toggle('pr-anim', anim);
    h.classList.toggle('pr-previa', TEMA.previa);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) { if (!meta.dataset.antes) meta.dataset.antes = meta.content; meta.content = escuro ? '#1b1406' : meta.dataset.antes; }
    if (ativo && !TEMA.ouvindo) { document.addEventListener('pointerdown', prToque, true); document.addEventListener('change', prTroca, true); TEMA.ouvindo = true; }
    if (!ativo && TEMA.ouvindo) { document.removeEventListener('pointerdown', prToque, true); document.removeEventListener('change', prTroca, true); TEMA.ouvindo = false; }
    barraTema();
  }

  // lado direito da barra do topo: selo + menu (Empresarial) ou botão de prévia (Essencial/Profissional)
  function barraTema() {
    const dir = document.querySelector('#plat-barra .pr-dir');
    if (!dir) return;
    dir.querySelectorAll('.pr-selo,.pr-menu-btn').forEach(x => x.remove());
    if (ehEmpresarial()) {
      dir.insertAdjacentHTML('beforeend', '<i class="pr-selo">★ EMPRESARIAL</i><button type="button" class="pr-menu-btn" aria-haspopup="true" title="Escolher tema e animações">🎨 Tema</button>');
      dir.querySelector('.pr-menu-btn').onclick = ev => { ev.stopPropagation(); menuTema(); };
    } else if (podePrevia() && !TEMA.previa) {
      dir.insertAdjacentHTML('beforeend', '<button type="button" class="pr-menu-btn" title="Veja como fica o painel no plano Empresarial">✨ Ver tema Empresarial</button>');
      dir.querySelector('.pr-menu-btn').onclick = () => abrirPrevia();
    }
  }

  function menuTema() {
    let m = document.getElementById('pr-menu');
    if (m) { m.remove(); return; }
    m = document.createElement('div'); m.id = 'pr-menu'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Tema');
    const op = (grupo, val, txt) => `<button type="button" data-g="${grupo}" data-v="${val}" class="${String(TEMA.pref[grupo]) === String(val) ? 'on' : ''}">${txt}</button>`;
    m.innerHTML = `<b>Tema</b><div class="pr-op">${op('tema', 'dourado', '✨ Dourado')}${op('tema', 'claro', '☀️ Claro')}</div>
      <b>Animações e vibração</b><div class="pr-op">${op('anim', true, 'Ligadas')}${op('anim', false, 'Desligadas')}</div>
      <small>A escolha é sua e vale em todos os seus aparelhos. Impressões e PDFs não mudam.</small>`;
    m.onclick = ev => {
      ev.stopPropagation();
      const b = ev.target.closest('button[data-g]'); if (!b) return;
      TEMA.pref[b.dataset.g] = b.dataset.g === 'anim' ? b.dataset.v === 'true' : b.dataset.v;
      salvarPref(); aplicarTema();
      m.querySelectorAll(`button[data-g="${b.dataset.g}"]`).forEach(x => x.classList.toggle('on', x === b));
    };
    document.body.appendChild(m);
    setTimeout(() => document.addEventListener('click', function fora(ev) {
      if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', fora); }
    }), 0);
  }
  function salvarPref() {
    try { localStorage.setItem(LS_PREF, JSON.stringify(TEMA.pref)); } catch (x) {}
    db.auth.updateUser({ data: { ke_tema: TEMA.pref.tema, ke_anim: TEMA.pref.anim } }).catch(() => {});
  }

  // prévia do tema para quem ainda não é Empresarial (não fica salva)
  function abrirPrevia() {
    TEMA.previa = true; aplicarTema();
    const nomePlano = TEMA.plano === 'essencial' ? 'Essencial' : 'Profissional';
    const d = document.createElement('div'); d.id = 'pr-previa'; d.setAttribute('role', 'status');
    d.innerHTML = `<span>✨ Prévia do tema do plano <b>Empresarial</b></span>
      <button type="button" class="pri" data-pv="quero">Quero o Empresarial</button><button type="button" data-pv="sair">Sair da prévia</button>`;
    d.onclick = ev => {
      const a = ev.target.closest('button[data-pv]'); if (!a) return;
      if (a.dataset.pv === 'quero') {
        const n = String((cfg && cfg.whatsappPlanos) || '').replace(/\D/g, '');
        const txt = encodeURIComponent(`Olá! Sou da ${TEMA.empresa} (plano ${nomePlano}) e quero o plano Empresarial.`);
        window.open(`https://wa.me/${n}?text=${txt}`, '_blank', 'noopener');
      } else fecharPrevia();
    };
    document.body.appendChild(d);
  }
  function fecharPrevia() {
    TEMA.previa = false;
    const d = document.getElementById('pr-previa'); if (d) d.remove();
    aplicarTema();
  }

  /* Interações. Vibração só no que importa; onda leve em todo botão; brilho só na ação principal. */
  const IMPORTANTE = /^[\W_]*(salvar|recebi|paguei|marcar como pago|confirmar|aprovar|publicar|finalizar|gerar pdf|enviar)/i;
  const vibrar = () => { try { navigator.vibrate && navigator.vibrate(15); } catch (x) {} };
  const animando = () => document.documentElement.classList.contains('pr-anim');
  function prToque(ev) {
    const b = ev.target.closest && ev.target.closest('button, .btn, .tb-btn, a.btn');
    if (!b || b.disabled || b.closest('#pr-menu, #pr-previa, #plat-barra')) return;
    if (!animando()) return;
    if ((b.type === 'submit' && b.form) || IMPORTANTE.test(b.textContent || '')) vibrar();
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height);
    const caixa = document.createElement('span'); caixa.className = 'pr-onda';
    const o = document.createElement('i');
    o.style.cssText = `width:${d}px;height:${d}px;left:${ev.clientX - r.left - d / 2}px;top:${ev.clientY - r.top - d / 2}px`;
    caixa.appendChild(o); b.appendChild(caixa);
    setTimeout(() => caixa.remove(), 500);
    if (b.matches('.btn.pri, .btn-pri, .btn-pdf, .primary')) {
      b.classList.remove('pr-brilho'); void b.offsetWidth; b.classList.add('pr-brilho');
      clearTimeout(b._prB); b._prB = setTimeout(() => b.classList.remove('pr-brilho'), 600);
    }
  }
  // ligar um produto no site (interruptor "Site"): faíscas + vibração (é publicar)
  function prTroca(ev) {
    const el = ev.target;
    if (!animando() || !el || el.type !== 'checkbox' || !el.checked || !el.closest('.sw')) return;
    vibrar();
    let c = document.getElementById('pr-faiscas');
    if (!c) { c = document.createElement('div'); c.id = 'pr-faiscas'; document.body.appendChild(c); }
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (let i = 0; i < 8; i++) {
      const s = document.createElement('span'); s.textContent = '✦';
      const a = Math.random() * Math.PI * 2, dist = 20 + Math.random() * 22;
      s.style.cssText = `left:${cx - 5}px;top:${cy - 8}px;--x:${Math.cos(a) * dist}px;--y:${Math.sin(a) * dist}px`;
      c.appendChild(s); setTimeout(() => s.remove(), 650);
    }
  }

  async function sair() {
    await db.auth.signOut();
    location.replace(raiz + 'index.html');
  }

  /* Barra fina no topo dos módulos: volta para a plataforma e mostra a empresa */
  function barraModulo(ctx, nomeModulo) {
    if (document.getElementById('plat-barra')) return;
    const b = document.createElement('div');
    b.id = 'plat-barra';
    b.innerHTML = `<a href="${raiz}index.html" title="Voltar para o início">← Início</a>
      <div class="pr-dir"><span>${esc(nomeModulo)} · <b>${esc(ctx.empresa.empresa_nome)}</b></span></div>`;
    const st = document.createElement('style');
    st.textContent = `#plat-barra{position:sticky;top:0;z-index:999;height:34px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:10px;
      padding:7px 14px;background:#06263a;color:#cfe3ee;font:600 13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
      #plat-barra a{color:#fff;text-decoration:none;background:rgba(255,255,255,.12);border-radius:8px;padding:5px 10px;white-space:nowrap}
      #plat-barra span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#plat-barra b{color:#ff8a33}`;
    document.head.appendChild(st);
    document.body.prepend(b);
    barraTema();
  }

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  return { db, raiz, cfg, usuario, empresaAtual, definirEmpresa, rpc, acessos, souAdmin, exigirModulo, sair, barraModulo, esc };
})();
