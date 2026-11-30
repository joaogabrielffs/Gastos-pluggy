// OAuth 2.1 mínimo e sem banco de dados, para o Claude se conectar com senha.
// Códigos e tokens são assinados com HMAC; trocar ACESSO_SENHA invalida todos.
import crypto from "node:crypto";

const b64u = (buf) => Buffer.from(buf).toString("base64url");
const segredo = () => {
  const s = process.env.TOKEN_SECRET;
  if (s && s.length >= 32) return s;
  // sem TOKEN_SECRET, deriva de dados que só existem no servidor
  return crypto.createHash("sha256").update(`${process.env.ACESSO_SENHA || ""}|${process.env.PLUGGY_CLIENT_SECRET || ""}`).digest("hex");
};
// muda quando a senha muda: tokens antigos deixam de valer
const versao = () => crypto.createHash("sha256").update(String(process.env.ACESSO_SENHA || "")).digest("base64url").slice(0, 10);

export function assina(dados, segundos) {
  const corpo = b64u(JSON.stringify({ ...dados, v: versao(), exp: Math.floor(Date.now() / 1000) + segundos }));
  const sig = b64u(crypto.createHmac("sha256", segredo()).update(corpo).digest());
  return `${corpo}.${sig}`;
}

export function confere(token, tipo) {
  const [corpo, sig] = String(token || "").split(".");
  if (!corpo || !sig) return null;
  const esperado = crypto.createHmac("sha256", segredo()).update(corpo).digest();
  const recebido = Buffer.from(sig, "base64url");
  if (recebido.length !== esperado.length || !crypto.timingSafeEqual(recebido, esperado)) return null;
  let d;
  try { d = JSON.parse(Buffer.from(corpo, "base64url").toString()); } catch { return null; }
  if (d.t !== tipo || d.v !== versao() || !(d.exp > Date.now() / 1000)) return null;
  return d;
}

export function senhaConfere(digitada) {
  const certa = String(process.env.ACESSO_SENHA || "");
  if (certa.length < 12) return false; // senha fraca ou ausente: ninguém entra
  const a = crypto.createHash("sha256").update(String(digitada || "")).digest();
  const b = crypto.createHash("sha256").update(certa).digest();
  return crypto.timingSafeEqual(a, b);
}

export function redirectPermitido(uri) {
  const extra = String(process.env.REDIRECTS_PERMITIDOS || "").split(/[\s,]+/).filter(Boolean);
  const lista = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback", ...extra];
  return lista.includes(String(uri || ""));
}

export function pkceConfere(verifier, challenge) {
  if (!verifier || !challenge) return false;
  return b64u(crypto.createHash("sha256").update(String(verifier)).digest()) === challenge;
}

export function metadados(base) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    registration_endpoint: `${base}/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["leitura"],
  };
}

export function recursoProtegido(base) {
  return { resource: `${base}/mcp`, authorization_servers: [base], bearer_methods_supported: ["header"], scopes_supported: ["leitura"] };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function paginaSenha(campos, erro) {
  const ocultos = Object.entries(campos).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gastos · Open Finance</title>
<style>body{font:16px system-ui,sans-serif;background:#f4f6fb;color:#1b2333;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}
form{background:#fff;padding:24px;border-radius:12px;box-shadow:0 2px 12px #0002;max-width:360px;width:100%}
h1{font-size:20px;margin:0 0 8px;color:#0b3a8c}p{margin:0 0 16px;color:#556}input[type=password]{width:100%;box-sizing:border-box;padding:12px;font-size:16px;border:1px solid #ccd;border-radius:8px}
button{margin-top:16px;width:100%;padding:12px;font-size:16px;border:0;border-radius:8px;background:#f26b1d;color:#fff;font-weight:600}.erro{color:#b00020;margin-top:12px}</style></head>
<body><form method="post" action="/authorize">${ocultos}<h1>Conectar ao Claude</h1><p>Digite a senha de acesso deste conector para o Claude ler suas contas (somente leitura).</p>
<input type="password" name="senha" autocomplete="current-password" autofocus required aria-label="Senha">
<button type="submit">Permitir acesso</button>${erro ? `<div class="erro">${esc(erro)}</div>` : ""}</form></body></html>`;
}
