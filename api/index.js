// Única função da Vercel: OAuth (senha) + servidor MCP (Streamable HTTP, sem estado).
import crypto from "node:crypto";
import ferramentas from "../lib/ferramentas.js";
import * as oauth from "../lib/oauth.js";

const VERSOES = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const ACESSO_SEG = 60 * 60; // 1 hora
const RENOVA_SEG = 30 * 24 * 60 * 60; // 30 dias

function base(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, "");
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

function caminho(req) {
  const u = new URL(req.url, "http://x");
  const p = u.pathname.startsWith("/api/index") ? "/" + (u.searchParams.get("p") || "") : u.pathname;
  return { path: p.replace(/\/+$/, "") || "/", query: u.searchParams };
}

async function corpo(req) {
  if (req.body !== undefined && req.body !== null && !(Buffer.isBuffer(req.body) && !req.body.length)) {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
    return parse(String(req.body), req.headers["content-type"]);
  }
  const partes = [];
  for await (const c of req) partes.push(c);
  return parse(Buffer.concat(partes).toString(), req.headers["content-type"]);
}
function parse(txt, tipo = "") {
  if (!txt) return {};
  if (/urlencoded/.test(tipo)) return Object.fromEntries(new URLSearchParams(txt));
  try { return JSON.parse(txt); } catch { return Object.fromEntries(new URLSearchParams(txt)); }
}

function envia(res, status, dados, headers = {}) {
  const ehTexto = typeof dados === "string";
  res.statusCode = status;
  res.setHeader("content-type", ehTexto ? "text/html; charset=utf-8" : "application/json");
  res.setHeader("cache-control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(ehTexto ? dados : dados === undefined ? "" : JSON.stringify(dados));
}

function cors(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "authorization, content-type, mcp-protocol-version, mcp-session-id");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-expose-headers", "www-authenticate, mcp-session-id");
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return envia(res, 204);
  const { path, query } = caminho(req);
  const B = base(req);
  try {
    // ---- descoberta OAuth ----
    if (path.startsWith("/.well-known/oauth-protected-resource")) return envia(res, 200, oauth.recursoProtegido(B));
    if (path.startsWith("/.well-known/oauth-authorization-server") || path.startsWith("/.well-known/openid-configuration"))
      return envia(res, 200, oauth.metadados(B));

    // ---- registro dinâmico de cliente (sem estado) ----
    if (path === "/register" && req.method === "POST") {
      const b = await corpo(req);
      const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
      if (!uris.length || !uris.every(oauth.redirectPermitido))
        return envia(res, 400, { error: "invalid_redirect_uri", error_description: "Endereço de retorno não permitido." });
      return envia(res, 201, {
        client_id: "claude-" + crypto.randomBytes(8).toString("hex"),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        redirect_uris: uris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        client_name: b.client_name || "Claude",
      });
    }

    // ---- tela de senha ----
    if (path === "/authorize") {
      const p = req.method === "POST" ? await corpo(req) : Object.fromEntries(query);
      const campos = {
        client_id: p.client_id || "",
        redirect_uri: p.redirect_uri || "",
        state: p.state || "",
        code_challenge: p.code_challenge || "",
        code_challenge_method: p.code_challenge_method || "",
        response_type: p.response_type || "",
        scope: p.scope || "",
        resource: p.resource || "",
      };
      if (!oauth.redirectPermitido(campos.redirect_uri)) return envia(res, 400, "<p>Endereço de retorno não permitido.</p>");
      if (campos.response_type !== "code" || campos.code_challenge_method !== "S256" || !campos.code_challenge)
        return envia(res, 400, "<p>Pedido de autorização inválido (precisa de PKCE S256).</p>");
      if (req.method !== "POST") return envia(res, 200, oauth.paginaSenha(campos));
      if (!oauth.senhaConfere(p.senha)) {
        await espera(1500); // atrasa tentativas de adivinhar
        return envia(res, 401, oauth.paginaSenha(campos, "Senha incorreta."));
      }
      const code = oauth.assina({ t: "code", cid: campos.client_id, ru: campos.redirect_uri, cc: campos.code_challenge }, 300);
      const volta = new URL(campos.redirect_uri);
      volta.searchParams.set("code", code);
      if (campos.state) volta.searchParams.set("state", campos.state);
      res.statusCode = 302;
      res.setHeader("location", volta.toString());
      res.setHeader("cache-control", "no-store");
      return res.end();
    }

    // ---- troca de código e renovação ----
    if (path === "/token" && req.method === "POST") {
      const b = await corpo(req);
      const emite = (cid) => ({
        access_token: oauth.assina({ t: "access", cid }, ACESSO_SEG),
        token_type: "Bearer",
        expires_in: ACESSO_SEG,
        refresh_token: oauth.assina({ t: "refresh", cid }, RENOVA_SEG),
        scope: "leitura",
      });
      if (b.grant_type === "authorization_code") {
        const d = oauth.confere(b.code, "code");
        if (!d || d.ru !== b.redirect_uri || (b.client_id && d.cid !== b.client_id) || !oauth.pkceConfere(b.code_verifier, d.cc))
          return envia(res, 400, { error: "invalid_grant" });
        return envia(res, 200, emite(d.cid));
      }
      if (b.grant_type === "refresh_token") {
        const d = oauth.confere(b.refresh_token, "refresh");
        if (!d) return envia(res, 400, { error: "invalid_grant" });
        return envia(res, 200, emite(d.cid));
      }
      return envia(res, 400, { error: "unsupported_grant_type" });
    }

    // ---- MCP ----
    if (path === "/mcp" || path === "/") {
      if (path === "/" && req.method === "GET") return envia(res, 200, { ok: true, servico: "gastos-pluggy", mcp: `${B}/mcp` });
      const auth = String(req.headers.authorization || "");
      const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!oauth.confere(tok, "access"))
        return envia(res, 401, { error: "invalid_token" }, {
          "www-authenticate": `Bearer resource_metadata="${B}/.well-known/oauth-protected-resource"`,
        });
      if (req.method !== "POST") return envia(res, 405, { error: "Use POST." }, { allow: "POST" });
      const msg = await corpo(req);
      if (Array.isArray(msg)) {
        const r = (await Promise.all(msg.map(rpc))).filter(Boolean);
        return r.length ? envia(res, 200, r) : envia(res, 202);
      }
      const r = await rpc(msg);
      return r ? envia(res, 200, r) : envia(res, 202);
    }

    return envia(res, 404, { error: "não encontrado" });
  } catch (e) {
    console.error(e);
    return envia(res, 500, { error: "erro_interno", error_description: e.message });
  }
}

async function rpc(m) {
  if (!m || typeof m !== "object") return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } };
  const { id, method, params = {} } = m;
  if (id === undefined || id === null) return null; // notificação
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: VERSOES.includes(params.protocolVersion) ? params.protocolVersion : VERSOES[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "gastos-pluggy", title: "Open Finance (Meu Pluggy)", version: "1.0.0" },
        instructions: "Lê contas, cartões e transações de uma pessoa pelo Meu Pluggy (Open Finance). Somente leitura. Datas em DD/MM/AAAA, valores em reais.",
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        tools: Object.entries(ferramentas).map(([name, f]) => ({
          name,
          description: f.description,
          inputSchema: f.inputSchema,
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const f = ferramentas[params.name];
      if (!f) return { jsonrpc: "2.0", id, error: { code: -32602, message: `Ferramenta desconhecida: ${params.name}` } };
      try {
        const r = await f.run(params.arguments || {});
        return ok({ content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `Erro: ${e.message}` }], isError: true });
      }
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Método não suportado: ${method}` } };
  }
}
