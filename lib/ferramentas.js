// Ferramentas MCP. Os nomes e o formato seguem o conector Meu Assessor,
// para o app "Gastos Mensais" usar este conector do mesmo jeito.
import * as pluggy from "./pluggy.js";

const FUSO = "America/Sao_Paulo";
const fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" });

export const brData = (isoOuDate) => (isoOuDate ? fmtData.format(new Date(isoOuDate)) : null);
const isoDeBr = (s) => {
  const m = String(s || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(s || "").trim())) return String(s).trim();
  return null;
};
const dia = (iso, k) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + k);
  return d.toISOString().slice(0, 10);
};
const ehCartao = (a) => a.type === "CREDIT" || a.subtype === "CREDIT_CARD";
const nomeConta = (a) => [a._instituicao, a.marketingName || a.name].filter(Boolean).join(" · ") || a.number || a.id;

export function converteTransacao(t, a) {
  // DEBIT = saiu dinheiro (despesa); CREDIT = entrou (receita).
  const tipoPluggy = t.type || (Number(t.amount) < 0 ? "DEBIT" : "CREDIT");
  const cm = t.creditCardMetadata || {};
  const cartao = ehCartao(a);
  return {
    id: t.id,
    data: brData(t.date),
    descricao: t.description || t.descriptionRaw || "",
    descricao_original: t.descriptionRaw && t.descriptionRaw !== t.description ? t.descriptionRaw : null,
    valor: Math.round(Math.abs(Number(t.amount) || 0) * 100) / 100,
    tipo: tipoPluggy === "DEBIT" ? "DESPESA" : "RECEITA",
    categoria: t.category || null,
    status: t.status || null,
    ...(cartao ? { cartao: a.id, nome_cartao: nomeConta(a) } : { conta: a.id, nome_conta: nomeConta(a) }),
    parcela: cm.installmentNumber && cm.totalInstallments ? `${cm.installmentNumber}/${cm.totalInstallments}` : null,
    pagador: t.paymentData?.payer?.name || null,
    recebedor: t.paymentData?.receiver?.name || null,
  };
}

const ferramentas = {
  transacoes: {
    description:
      "Lista as transações (contas e cartões) da titular no período. Datas em DD/MM/AAAA. Devolve {total, transacoes[]} em ordem da mais recente; se total > quantidade devolvida, diminua o período.",
    inputSchema: {
      type: "object",
      properties: {
        data_inicio: { type: "string", description: "DD/MM/AAAA" },
        data_fim: { type: "string", description: "DD/MM/AAAA (inclusive)" },
        limite: { type: "number", description: "Máximo de transações (padrão 50, máx. 500)" },
      },
      required: ["data_inicio", "data_fim"],
      additionalProperties: false,
    },
    async run({ data_inicio, data_fim, limite = 50 }) {
      const de = isoDeBr(data_inicio), ate = isoDeBr(data_fim);
      if (!de || !ate) throw new Error("Use datas no formato DD/MM/AAAA.");
      if (de > ate) throw new Error("data_inicio é depois de data_fim.");
      const lim = Math.max(1, Math.min(500, Math.floor(Number(limite) || 50)));
      const accs = await pluggy.contas();
      const todas = [];
      for (const a of accs) {
        // a Pluggy filtra em UTC; pegamos um dia a mais e filtramos pela data de Brasília
        const txs = await pluggy.transacoes(a.id, de, dia(ate, 1));
        for (const t of txs) {
          const c = converteTransacao(t, a);
          const iso = isoDeBr(c.data);
          if (iso && iso >= de && iso <= ate) todas.push(c);
        }
      }
      todas.sort((x, y) => (isoDeBr(y.data) || "").localeCompare(isoDeBr(x.data) || ""));
      return { total: todas.length, transacoes: todas.slice(0, lim) };
    },
  },

  saldos_e_contas: {
    description: "Lista as contas bancárias da titular (corrente, poupança) com saldo atual.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const accs = await pluggy.contas();
      return {
        contas: accs.filter((a) => !ehCartao(a)).map((a) => ({
          id_conta: a.id,
          nome: nomeConta(a),
          instituicao: a._instituicao,
          tipo: a.subtype || a.type,
          numero: a.number || null,
          saldo: typeof a.balance === "number" ? a.balance : null,
          moeda: a.currencyCode || "BRL",
        })),
      };
    },
  },

  cartoes_e_faturas: {
    description: "Lista os cartões de crédito da titular com limite, datas e faturas fechadas.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const accs = (await pluggy.contas()).filter(ehCartao);
      const cartoes = [];
      for (const a of accs) {
        const cd = a.creditData || {};
        const fs = await pluggy.faturas(a.id);
        cartoes.push({
          id_cartao: a.id,
          nome_cartao: nomeConta(a),
          instituicao: a._instituicao,
          final: a.number || null,
          limite: cd.creditLimit ?? null,
          disponivel: cd.availableCreditLimit ?? null,
          saldo_atual: typeof a.balance === "number" ? a.balance : null,
          fechamento: brData(cd.balanceCloseDate),
          vencimento: brData(cd.balanceDueDate),
          faturas: fs
            .map((f) => ({ id: f.id, vencimento: brData(f.dueDate), total: f.totalAmount ?? null, minimo: f.minimumPaymentAmount ?? null }))
            .sort((x, y) => (isoDeBr(y.vencimento) || "").localeCompare(isoDeBr(x.vencimento) || "")),
        });
      }
      return { cartoes };
    },
  },

  status_conexoes: {
    description: "Mostra os bancos ligados no Meu Pluggy e quando foram atualizados pela última vez.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const out = [];
      for (const id of pluggy.itemIds()) {
        try {
          const it = await pluggy.item(id);
          out.push({ item: id, banco: it.connector?.name || null, status: it.status, atualizado_em: it.lastUpdatedAt || it.updatedAt || null, erro: it.error?.message || null });
        } catch (e) {
          out.push({ item: id, erro: e.message });
        }
      }
      return { conexoes: out };
    },
  },
};

export default ferramentas;
