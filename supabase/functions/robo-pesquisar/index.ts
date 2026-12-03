// =====================================================================
//  PLATAFORMA KE — função "robo-pesquisar" (Supabase Edge Function)
//  Botão "🔎 Pesquisar agora" da tela Cotações → 🤖 Internet.
//  Manda o robô de preços (tarefa do Claude) começar uma pesquisa nova.
//
//  Segredos (Supabase → Edge Functions → Secrets):
//   ROBO_FIRE_URL  "Fire URL" da tarefa no Claude
//                  (https://api.anthropic.com/v1/claude_code/routines/trig_.../fire)
//   ROBO_TOKEN     token gerado em "Generate token" (começa com sk-ant-oat01-)
//
//  A chave nunca vai para o navegador: o app só recebe "começou" ou o motivo de não ter começado.
//  Só o dono da empresa (ou o admin da plataforma) pode disparar.
// =====================================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// sempre 200: o app lê { ok, codigo, erro }
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

const STATUS_URL = "https://raw.githubusercontent.com/AmassaPatoo/tms-carretas/main/robo/status.json";

async function rpc(req: Request, nome: string, args: Record<string, unknown>) {
  const url = Deno.env.get("SUPABASE_URL"), anon = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
  const auth = req.headers.get("Authorization") || "";
  if (!url || !anon || !auth) return null;
  const r = await fetch(`${url}/rest/v1/rpc/${nome}`, {
    method: "POST", headers: { apikey: anon, Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(args),
  });
  return r.ok ? await r.json() : null;
}

async function podeDisparar(req: Request, empresa: string) {
  if (!/^[0-9a-f-]{36}$/.test(empresa)) return false;
  if ((await rpc(req, "core_e_admin", {})) === true) return true;
  return (await rpc(req, "core_papel", { p_empresa: empresa })) === "dono";
}

// evita duas pesquisas ao mesmo tempo (cada uma gasta uso da conta do Claude)
async function jaPesquisando(): Promise<string | null> {
  try {
    const r = await fetch(STATUS_URL + "?t=" + Date.now(), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const s = await r.json();
    if (s?.estado !== "pesquisando" || !s.inicio) return null;
    const min = (Date.now() - new Date(s.inicio).getTime()) / 60000;
    return min >= 0 && min < 90 ? s.inicio : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, codigo: "metodo", erro: "Use POST" });
  let body: any; try { body = await req.json(); } catch { body = {}; }

  if (!(await podeDisparar(req, String(body?.empresa || ""))))
    return json({ ok: false, codigo: "sem_permissao", erro: "Só o dono da empresa pode pedir uma pesquisa nova." });

  const fireUrl = Deno.env.get("ROBO_FIRE_URL") || "", token = Deno.env.get("ROBO_TOKEN") || "";
  if (!/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/.test(fireUrl) || !token)
    return json({ ok: false, codigo: "nao_configurado", erro: "O botão ainda não foi ligado ao robô (faltam ROBO_FIRE_URL e ROBO_TOKEN nos segredos do Supabase)." });

  const desde = await jaPesquisando();
  if (desde) return json({ ok: false, codigo: "ja_pesquisando", inicio: desde, erro: "O robô já está pesquisando agora." });

  let r: Response;
  try {
    r = await fetch(fireUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    return json({ ok: false, codigo: "rede", erro: "Não consegui falar com o Claude agora. Tente de novo em alguns minutos." });
  }
  if (r.ok) {
    const d = await r.json().catch(() => ({}));
    return json({ ok: true, inicio: new Date().toISOString(), sessao: d?.claude_code_session_url || null });
  }
  const t = await r.text().catch(() => "");
  let msg = ""; try { msg = JSON.parse(t)?.error?.message || ""; } catch { /* */ }
  const codigo = r.status === 401 || r.status === 403 ? "chave_invalida"
    : r.status === 404 ? "tarefa_nao_encontrada"
    : r.status === 429 ? "limite"
    : r.status === 400 && /pause/i.test(msg) ? "pausado"
    : "erro";
  const erro = {
    chave_invalida: "A chave do robô não vale mais (foi trocada ou apagada no Claude). Gere outra e atualize o segredo ROBO_TOKEN.",
    tarefa_nao_encontrada: "A tarefa do robô não foi encontrada no Claude. Confira o ROBO_FIRE_URL.",
    limite: "Muitos pedidos em pouco tempo. Espere um pouco e tente de novo.",
    pausado: "A tarefa do robô está desligada no Claude. Ligue a chave dela em claude.ai/code/routines.",
    erro: "O Claude recusou o pedido (" + r.status + "). Tente de novo mais tarde.",
  }[codigo];
  return json({ ok: false, codigo, erro, detalhe: msg.slice(0, 300) });
});
