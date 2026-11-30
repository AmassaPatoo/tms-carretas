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
    planoPremium(e.empresa_id);
    return { db, usuario: u, empresa: e, admin, raiz };
  }

  /* ---------- Tema dourado + interações: só no plano Empresarial ----------
     Liga na hora se a empresa já era Empresarial da última vez (sem piscar)
     e confere o plano no banco em seguida (liga ou desliga conforme a resposta). */
  const LS_PREMIUM = 'plat_premium_';
  function planoPremium(id) {
    let antes = false;
    try { antes = localStorage.getItem(LS_PREMIUM + id) === '1'; } catch (e) {}
    if (antes) ligarPremium();
    rpc('core_meu_plano', { p_empresa: id }).then(pl => {
      const sim = !!(pl && pl.plano === 'empresarial');
      try { sim ? localStorage.setItem(LS_PREMIUM + id, '1') : localStorage.removeItem(LS_PREMIUM + id); } catch (e) {}
      if (sim) ligarPremium(); else if (antes) desligarPremium();
    }).catch(() => {});
  }

  let premiumLigado = false;
  function ligarPremium() {
    if (premiumLigado) return; premiumLigado = true;
    const h = document.documentElement;
    h.classList.add('premium');
    if (document.querySelector('link[href*="cotacoes/cotacoes.css"], link[href$="cotacoes.css"]')) h.classList.add('premium-tema');
    if (!document.getElementById('pr-css')) {
      const l = document.createElement('link');
      l.id = 'pr-css'; l.rel = 'stylesheet'; l.href = raiz + 'core/premium.css';
      document.head.appendChild(l);
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && h.classList.contains('premium-tema')) { meta.dataset.antes = meta.content; meta.content = '#1b1406'; }
    seloBarra();
    document.addEventListener('pointerdown', prToque, true);
    document.addEventListener('change', prTroca, true);
  }
  function desligarPremium() {
    premiumLigado = false;
    document.documentElement.classList.remove('premium', 'premium-tema');
    const s = document.querySelector('#plat-barra .pr-selo'); if (s) s.remove();
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && meta.dataset.antes) meta.content = meta.dataset.antes;
    document.removeEventListener('pointerdown', prToque, true);
    document.removeEventListener('change', prTroca, true);
  }
  function seloBarra() {
    const b = document.querySelector('#plat-barra span');
    if (!b) return void setTimeout(() => premiumLigado && seloBarra(), 300);
    if (!b.querySelector('.pr-selo')) b.insertAdjacentHTML('beforeend', '<i class="pr-selo">★ EMPRESARIAL</i>');
  }
  const semMovimento = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const vibrar = () => { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} };

  // botão que afunda (CSS), onda dourada no ponto do toque, brilho nos botões dourados e vibração curta
  function prToque(ev) {
    const b = ev.target.closest && ev.target.closest('button, .btn, .tb-btn, a.btn');
    if (!b || b.disabled) return;
    vibrar();
    if (semMovimento()) return;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height);
    const caixa = document.createElement('span'); caixa.className = 'pr-onda';
    const o = document.createElement('i');
    o.style.cssText = `width:${d}px;height:${d}px;left:${ev.clientX - r.left - d / 2}px;top:${ev.clientY - r.top - d / 2}px`;
    caixa.appendChild(o); b.appendChild(caixa);
    setTimeout(() => caixa.remove(), 600);
    if (b.matches('.btn.pri, .tb-btn, .abas button, .filtro-st button')) {
      b.classList.remove('pr-brilho'); void b.offsetWidth; b.classList.add('pr-brilho');
      clearTimeout(b._prB); b._prB = setTimeout(() => b.classList.remove('pr-brilho'), 650);
    }
  }
  // faíscas ao ligar um interruptor (ex.: "Site")
  function prTroca(ev) {
    const el = ev.target;
    if (!el || el.type !== 'checkbox' || !el.checked || !el.closest('.sw')) return;
    vibrar();
    if (semMovimento()) return;
    let c = document.getElementById('pr-faiscas');
    if (!c) { c = document.createElement('div'); c.id = 'pr-faiscas'; document.body.appendChild(c); }
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('span'); s.textContent = '✦';
      const a = Math.random() * Math.PI * 2, dist = 22 + Math.random() * 26;
      s.style.cssText = `left:${cx - 5}px;top:${cy - 8}px;--x:${Math.cos(a) * dist}px;--y:${Math.sin(a) * dist}px`;
      c.appendChild(s); setTimeout(() => s.remove(), 750);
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
      <span>${esc(nomeModulo)} · <b>${esc(ctx.empresa.empresa_nome)}</b></span>`;
    const st = document.createElement('style');
    st.textContent = `#plat-barra{position:sticky;top:0;z-index:999;height:34px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:10px;
      padding:7px 14px;background:#06263a;color:#cfe3ee;font:600 13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
      #plat-barra a{color:#fff;text-decoration:none;background:rgba(255,255,255,.12);border-radius:8px;padding:5px 10px;white-space:nowrap}
      #plat-barra span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#plat-barra b{color:#ff8a33}`;
    document.head.appendChild(st);
    document.body.prepend(b);
  }

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  return { db, raiz, cfg, usuario, empresaAtual, definirEmpresa, rpc, acessos, souAdmin, exigirModulo, sair, barraModulo, esc };
})();
