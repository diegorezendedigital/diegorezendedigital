// Nota fiscal da venda (NF-e), lida do XML: valores do total (ICMSTot) e identificação.

/** Mercado Livre: a partir desta data o frete pago pelo comprador (que vai na nota fiscal) entra na base do imposto. */
export const INICIO_FRETE_NA_NOTA_ML = "2027-01-01T00:00:00-03:00";
export const freteNaNotaML = (data: string | null | undefined) => !!data && new Date(data).getTime() >= new Date(INICIO_FRETE_NA_NOTA_ML).getTime();
export type NotaFiscal = {
  origem: "emissor_ml" | "anexada" | "shopee";
  resumida?: boolean; // só o resumo (número, chave e totais), sem o XML: frete, despesas e impostos não vêm separados
  destinatario?: string; // nome de quem recebe a nota (o cliente)
  numero: string;
  serie: string;
  chave: string;
  emitidaEm: string | null;
  produtos: number; // vProd
  frete: number; // vFrete: frete cobrado do comprador
  seguro: number; // vSeg
  desconto: number; // vDesc
  outras: number; // vOutro: outras despesas acessórias (acréscimos)
  ipi: number; // vIPI
  st: number; // vST: ICMS por substituição tributária
  total: number; // vNF
  impostos: { rotulo: string; valor: number }[]; // destacados na nota
};

// Bloco invoice_data do detalhe do pedido da Shopee (Brasil): a nota que o vendedor enviou para a Shopee.
// undefined: a Shopee não mandou o campo; null: mandou sem nota; senão, o resumo da nota (a Shopee não devolve o XML).
export function notaDaShopee(inv: unknown): NotaFiscal | null | undefined {
  if (inv === undefined) return undefined;
  if (!inv || typeof inv !== "object") return null;
  const o = inv as { number?: unknown; series_number?: unknown; access_key?: unknown; issue_date?: unknown; total_value?: unknown; products_total_value?: unknown };
  const numero = String(o.number ?? "").trim();
  const chave = String(o.access_key ?? "").replace(/\D/g, "");
  if (!numero && !chave) return null;
  const num = (v: unknown) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0;
  };
  const data = Number(o.issue_date);
  const total = num(o.total_value);
  return {
    origem: "shopee",
    resumida: true,
    numero,
    serie: String(o.series_number ?? "").trim(),
    chave,
    emitidaEm: data > 0 ? new Date(data > 1e12 ? data : data * 1000).toISOString() : null,
    produtos: num(o.products_total_value) || total,
    frete: 0,
    seguro: 0,
    desconto: 0,
    outras: 0,
    ipi: 0,
    st: 0,
    total,
    impostos: [],
  };
}

export type RespostaNota = { ok: true; nota: NotaFiscal } | { ok: false; motivo: "sem_nota" | "sem_conexao" | "erro"; mensagem: string };

function tag(xml: string, nome: string): string {
  const m = new RegExp(`<(?:\\w+:)?${nome}>([^<]*)</(?:\\w+:)?${nome}>`).exec(xml);
  return m ? m[1].trim() : "";
}
const valor = (xml: string, nome: string) => {
  const v = Number(tag(xml, nome).replace(",", "."));
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
};

/** Lê os valores de uma NF-e (XML). Devolve null se não for uma NF-e. */
export function lerNotaFiscalXml(xml: string): Omit<NotaFiscal, "origem"> | null {
  const tot = /<(?:\w+:)?ICMSTot>([\s\S]*?)<\/(?:\w+:)?ICMSTot>/.exec(xml);
  if (!tot) return null;
  const t = tot[1];
  const ide = (/<(?:\w+:)?ide>([\s\S]*?)<\/(?:\w+:)?ide>/.exec(xml) || ["", ""])[1];
  const chave = (/Id="NFe(\d{44})"/.exec(xml) || ["", ""])[1] || tag(xml, "chNFe");
  const dest = (/<(?:\w+:)?dest>([\s\S]*?)<\/(?:\w+:)?dest>/.exec(xml) || ["", ""])[1];
  const destinatario = tag(dest, "xNome")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .trim();
  const impostos = [
    { rotulo: "ICMS", valor: valor(t, "vICMS") },
    { rotulo: "ICMS de substituição tributária", valor: valor(t, "vST") },
    { rotulo: "FCP", valor: valor(t, "vFCP") },
    { rotulo: "IPI", valor: valor(t, "vIPI") },
    { rotulo: "PIS", valor: valor(t, "vPIS") },
    { rotulo: "COFINS", valor: valor(t, "vCOFINS") },
  ].filter((x) => x.valor > 0);
  const aprox = valor(t, "vTotTrib");
  if (aprox > 0) impostos.push({ rotulo: "Tributos aproximados (Lei da Transparência)", valor: aprox });
  return {
    numero: tag(ide, "nNF"),
    serie: tag(ide, "serie"),
    chave,
    emitidaEm: tag(ide, "dhEmi") || tag(ide, "dEmi") || null,
    produtos: valor(t, "vProd"),
    frete: valor(t, "vFrete"),
    seguro: valor(t, "vSeg"),
    desconto: valor(t, "vDesc"),
    outras: valor(t, "vOutro"),
    ipi: valor(t, "vIPI"),
    st: valor(t, "vST"),
    total: valor(t, "vNF"),
    impostos,
    ...(destinatario ? { destinatario } : {}),
  };
}
