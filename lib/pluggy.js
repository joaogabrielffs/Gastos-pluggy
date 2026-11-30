// Cliente mínimo da API da Pluggy (somente leitura).
// Documentação: https://docs.pluggy.ai

const API = process.env.PLUGGY_API_URL || "https://api.pluggy.ai";
let chave = null; // { apiKey, exp }

async function apiKey() {
  if (chave && chave.exp > Date.now()) return chave.apiKey;
  const { PLUGGY_CLIENT_ID: clientId, PLUGGY_CLIENT_SECRET: clientSecret } = process.env;
  if (!clientId || !clientSecret) throw new Error("Faltam PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET nas variáveis de ambiente.");
  const r = await fetch(`${API}/auth`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  if (!r.ok) throw new Error(`Pluggy recusou o Client ID/Secret (HTTP ${r.status}).`);
  const j = await r.json();
  // a chave vale 2 horas; renovamos antes
  chave = { apiKey: j.apiKey, exp: Date.now() + 100 * 60 * 1000 };
  return chave.apiKey;
}

async function get(path, { opcional = false } = {}) {
  const r = await fetch(`${API}${path}`, { headers: { "X-API-KEY": await apiKey(), accept: "application/json" } });
  if (opcional && !r.ok) return { erro: r.status };
  if (r.status === 401 || r.status === 403) chave = null;
  if (!r.ok) throw new Error(`Pluggy ${path.split("?")[0]} respondeu HTTP ${r.status}.`);
  return r.json();
}

export function itemIds() {
  return String(process.env.PLUGGY_ITEM_IDS || "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function item(id) {
  return get(`/items/${encodeURIComponent(id)}`);
}

export async function contas() {
  const ids = itemIds();
  if (!ids.length) throw new Error("Falta PLUGGY_ITEM_IDS nas variáveis de ambiente.");
  const out = [];
  for (const id of ids) {
    const [it, acc] = await Promise.all([item(id).catch(() => null), get(`/accounts?itemId=${encodeURIComponent(id)}`)]);
    const instituicao = it?.connector?.name || null;
    for (const a of acc.results || []) out.push({ ...a, _instituicao: instituicao, _item: it });
  }
  return out;
}

// Transações de uma conta num período (datas AAAA-MM-DD).
// Tenta a rota v2 (cursor "next"); se não existir, usa a v1 (páginas).
export async function transacoes(accountId, de, ate) {
  const acc = encodeURIComponent(accountId);
  const v2 = await get(`/v2/transactions?accountId=${acc}&dateFrom=${de}&dateTo=${ate}`, { opcional: true });
  if (!v2.erro) {
    const out = [...(v2.results || [])];
    let next = v2.next;
    for (let n = 0; next && n < 50; n++) {
      const q = String(next).replace(/^.*\?/, "");
      const p = await get(`/v2/transactions?${q}`);
      out.push(...(p.results || []));
      next = p.next;
    }
    return out;
  }
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const p = await get(`/transactions?accountId=${acc}&from=${de}&to=${ate}&pageSize=500&page=${page}`);
    out.push(...(p.results || []));
    if (!p.totalPages || page >= p.totalPages) break;
  }
  return out;
}

export async function faturas(accountId) {
  const p = await get(`/bills?accountId=${encodeURIComponent(accountId)}`, { opcional: true });
  return p.erro ? [] : p.results || [];
}
