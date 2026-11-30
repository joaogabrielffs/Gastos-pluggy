// Teste de ponta a ponta com uma Pluggy de mentira: OAuth com senha + chamadas MCP.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";

let pluggy, app, B;
const SENHA = "senha-de-teste-123";

before(async () => {
  pluggy = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const j = (d, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(d)); };
    if (u.pathname === "/auth") return j({ apiKey: "k1" });
    if (req.headers["x-api-key"] !== "k1") return j({}, 401);
    if (u.pathname === "/items/item1") return j({ id: "item1", status: "UPDATED", connector: { name: "Nubank" }, lastUpdatedAt: "2026-11-29T10:00:00Z" });
    if (u.pathname === "/accounts")
      return j({ results: [
        { id: "cc1", type: "BANK", subtype: "CHECKING_ACCOUNT", name: "Conta", balance: 1234.5, number: "123" },
        { id: "cart1", type: "CREDIT", subtype: "CREDIT_CARD", name: "Ultravioleta", number: "9876", balance: 500,
          creditData: { creditLimit: 10000, availableCreditLimit: 9500, balanceCloseDate: "2026-12-02T03:00:00Z", balanceDueDate: "2026-12-09T03:00:00Z" } },
      ] });
    if (u.pathname === "/v2/transactions") {
      const acc = u.searchParams.get("accountId");
      if (acc === "cc1" && !u.searchParams.get("cursor"))
        return j({ results: [{ id: "t1", date: "2026-11-10T03:00:00Z", description: "Pix recebido Maria", amount: 200, type: "CREDIT", category: "Transfer", status: "POSTED" }], next: "?accountId=cc1&cursor=2" });
      if (acc === "cc1") return j({ results: [{ id: "t2", date: "2026-11-30T02:00:00Z", description: "Padaria", amount: -15.5, type: "DEBIT", status: "POSTED" }], next: null });
      return j({ results: [{ id: "t3", date: "2026-11-12T15:00:00Z", description: "Supermercado", amount: 300.456, type: "DEBIT", category: "Groceries",
        creditCardMetadata: { installmentNumber: 2, totalInstallments: 6 } }], next: null });
    }
    if (u.pathname === "/bills") return j({ results: [{ id: "f1", dueDate: "2026-11-09T03:00:00Z", totalAmount: 812.3, minimumPaymentAmount: 120 }] });
    j({}, 404);
  });
  await new Promise((r) => pluggy.listen(0, r));
  Object.assign(process.env, {
    PLUGGY_API_URL: `http://127.0.0.1:${pluggy.address().port}`,
    PLUGGY_CLIENT_ID: "id", PLUGGY_CLIENT_SECRET: "sec", PLUGGY_ITEM_IDS: "item1",
    ACESSO_SENHA: SENHA, TOKEN_SECRET: "x".repeat(40),
  });
  const { default: handler } = await import("../api/index.js");
  app = http.createServer(handler);
  await new Promise((r) => app.listen(0, r));
  B = `http://localhost:${app.address().port}`;
});
after(() => { pluggy.close(); app.close(); });

const RU = "https://claude.ai/api/mcp/auth_callback";

async function login(senha = SENHA) {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const reg = await (await fetch(`${B}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [RU] }) })).json();
  const campos = { client_id: reg.client_id, redirect_uri: RU, state: "abc", code_challenge: challenge, code_challenge_method: "S256", response_type: "code" };
  const pag = await fetch(`${B}/authorize?${new URLSearchParams(campos)}`);
  assert.equal(pag.status, 200);
  assert.match(await pag.text(), /type="password"/);
  const r = await fetch(`${B}/authorize`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...campos, senha }) });
  if (r.status !== 302) return { status: r.status };
  const loc = new URL(r.headers.get("location"));
  assert.equal(loc.searchParams.get("state"), "abc");
  const tok = await fetch(`${B}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: loc.searchParams.get("code"), redirect_uri: RU, client_id: reg.client_id, code_verifier: verifier }) });
  return { status: 302, tok: await tok.json() };
}

const mcp = (tok, body) => fetch(`${B}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${tok}` }, body: JSON.stringify(body) });
const chama = async (tok, name, args = {}) => (await (await mcp(tok, { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } })).json()).result;

test("sem token devolve 401 com metadados", async () => {
  const r = await fetch(`${B}/mcp`, { method: "POST", body: "{}" });
  assert.equal(r.status, 401);
  assert.match(r.headers.get("www-authenticate"), /oauth-protected-resource/);
  const meta = await (await fetch(`${B}/.well-known/oauth-authorization-server`)).json();
  assert.equal(meta.token_endpoint, `${B}/token`);
});

test("redirect de fora é recusado", async () => {
  const r = await fetch(`${B}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://evil.example/cb"] }) });
  assert.equal(r.status, 400);
});

test("senha errada não entra", async () => {
  const r = await login("errada-errada-errada");
  assert.equal(r.status, 401);
});

test("fluxo completo e ferramentas", async () => {
  const { tok } = await login();
  assert.ok(tok.access_token && tok.refresh_token);

  const init = await (await mcp(tok.access_token, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })).json();
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal((await mcp(tok.access_token, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);

  const lista = await (await mcp(tok.access_token, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
  assert.deepEqual(lista.result.tools.map((t) => t.name).sort(), ["cartoes_e_faturas", "saldos_e_contas", "status_conexoes", "transacoes"]);

  const tx = (await chama(tok.access_token, "transacoes", { data_inicio: "01/11/2026", data_fim: "29/11/2026", limite: 50 })).structuredContent;
  // t2: 30/11 02:00 UTC = 29/11 23:00 em Brasília, então entra no período
  assert.equal(tx.total, 3);
  const porId = Object.fromEntries(tx.transacoes.map((t) => [t.id, t]));
  assert.equal(porId.t2.data, "29/11/2026");
  assert.equal(porId.t1.tipo, "RECEITA");
  assert.equal(porId.t1.conta, "cc1");
  assert.equal(porId.t3.tipo, "DESPESA");
  assert.equal(porId.t3.valor, 300.46);
  assert.equal(porId.t3.cartao, "cart1");
  assert.equal(porId.t3.parcela, "2/6");
  assert.equal(porId.t3.nome_cartao, "Nubank · Ultravioleta");
  assert.equal(tx.transacoes[0].id, "t2"); // mais recente primeiro

  const lim = (await chama(tok.access_token, "transacoes", { data_inicio: "01/11/2026", data_fim: "29/11/2026", limite: 1 })).structuredContent;
  assert.equal(lim.total, 3);
  assert.equal(lim.transacoes.length, 1);

  const contas = (await chama(tok.access_token, "saldos_e_contas")).structuredContent;
  assert.deepEqual(contas.contas.map((c) => c.id_conta), ["cc1"]);
  assert.equal(contas.contas[0].saldo, 1234.5);

  const cart = (await chama(tok.access_token, "cartoes_e_faturas")).structuredContent;
  assert.equal(cart.cartoes[0].vencimento, "09/12/2026");
  assert.equal(cart.cartoes[0].faturas[0].total, 812.3);

  const st = (await chama(tok.access_token, "status_conexoes")).structuredContent;
  assert.equal(st.conexoes[0].banco, "Nubank");

  const erro = await chama(tok.access_token, "transacoes", { data_inicio: "2026/11/01", data_fim: "x" });
  assert.equal(erro.isError, true);

  // renovação
  const novo = await (await fetch(`${B}/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ grant_type: "refresh_token", refresh_token: tok.refresh_token }) })).json();
  assert.ok(novo.access_token);
  // refresh token não serve como access token
  assert.equal((await mcp(tok.refresh_token, { jsonrpc: "2.0", id: 3, method: "ping" })).status, 401);
});

test("trocar a senha invalida tokens antigos", async () => {
  const { tok } = await login();
  process.env.ACESSO_SENHA = "outra-senha-forte-456";
  assert.equal((await mcp(tok.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status, 401);
  process.env.ACESSO_SENHA = SENHA;
});

test("rota reescrita pela Vercel (/api/index?p=...)", async () => {
  const r = await fetch(`${B}/api/index?p=.well-known/oauth-protected-resource`);
  assert.equal((await r.json()).resource, `${B}/mcp`);
});
