import { ML_API, getAccessToken, mlGet } from "@/lib/server/ml";
import { lerNotaFiscalXml } from "@/lib/nota-fiscal";
import type { RespostaNota } from "@/lib/nota-fiscal";

type Resposta = { status: number; corpo: string };

// GET no Mercado Livre devolvendo o texto (o XML da nota não é JSON)
async function pegar(token: string, caminhoOuUrl: string): Promise<Resposta> {
  const url = caminhoOuUrl.startsWith("http") ? caminhoOuUrl : `${ML_API}${caminhoOuUrl}`;
  if (!url.startsWith(ML_API)) return { status: 0, corpo: "" }; // o token só vai para a API do Mercado Livre
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    return { status: res.status, corpo: await res.text().catch(() => "") };
  } catch {
    return { status: 0, corpo: "" };
  }
}

const json = (txt: string): unknown => {
  try {
    return JSON.parse(txt);
  } catch {
    return null;
  }
};

type Invoice = {
  id?: string | number;
  status?: string;
  xml_location?: string;
  danfe_location?: string;
  attributes?: { xml_location?: string; danfe_location?: string };
};

function primeiraNota(j: unknown): Invoice | null {
  if (!j || typeof j !== "object") return null;
  const lista = Array.isArray(j) ? j : Array.isArray((j as { results?: unknown[] }).results) ? (j as { results: unknown[] }).results : [j];
  const ok = (lista as Invoice[]).filter((x) => x && typeof x === "object" && (x.id != null || x.xml_location || x.attributes?.xml_location));
  return ok.find((x) => String(x.status ?? "").toLowerCase() === "authorized") ?? ok[0] ?? null;
}

// Nota fiscal de um pedido do Mercado Livre (só leitura), pelo XML:
// 1) emitida pelo emissor do Mercado Livre (Full emite sozinho); 2) XML anexado na venda (pelo vendedor ou pelo ERP).
export async function notaFiscalML(storeId: string, conta: string, orderId: string): Promise<RespostaNota> {
  const token = await getAccessToken(storeId, conta);
  if (!token) return { ok: false, motivo: "sem_conexao", mensagem: "A conta do Mercado Livre desta venda não está conectada. Reconecte em Integrações." };
  const tentativas: string[] = [];
  let pedido: { pack_id?: number | string | null; shipping?: { id?: number | string | null }; seller?: { id?: number | string } } = {};
  try {
    pedido = await mlGet(token, `/orders/${encodeURIComponent(orderId)}`);
  } catch (e) {
    tentativas.push(`pedido: ${e instanceof Error ? e.message : "erro"}`);
  }
  const vendedor = String(pedido.seller?.id ?? conta);
  const envio = pedido.shipping?.id ? String(pedido.shipping.id) : "";

  // 1) Emissor de notas do Mercado Livre: pelo pedido e, se não achar, pelo envio
  const caminhos = [`/users/${vendedor}/invoices/orders/${encodeURIComponent(orderId)}`];
  if (envio) caminhos.push(`/users/${vendedor}/invoices/shipments/${envio}`);
  for (const c of caminhos) {
    const r = await pegar(token, c);
    tentativas.push(`${c.indexOf("/shipments/") > 0 ? "emissor/envio" : "emissor/pedido"} ${r.status}`);
    if (r.status !== 200) continue;
    const inv = primeiraNota(json(r.corpo));
    if (!inv) continue;
    let xml = "";
    const localXml = inv.xml_location ?? inv.attributes?.xml_location;
    if (localXml) {
      const x = await pegar(token, localXml);
      tentativas.push(`xml_location ${x.status}`);
      if (x.status === 200) xml = x.corpo;
    }
    if (!xml && inv.id != null) {
      const x = await pegar(token, `/users/${vendedor}/invoices/documents/xml/${encodeURIComponent(String(inv.id))}/authorized`);
      tentativas.push(`xml ${x.status}`);
      if (x.status === 200) xml = x.corpo;
    }
    const nota = xml ? lerNotaFiscalXml(xml) : null;
    if (nota) return { ok: true, nota: { ...nota, origem: "emissor_ml" } };
  }

  // 2) XML anexado na venda (pacote; venda sem carrinho usa o próprio número do pedido)
  const pacote = String(pedido.pack_id ?? orderId);
  const r2 = await pegar(token, `/packs/${encodeURIComponent(pacote)}/fiscal_documents`);
  tentativas.push(`anexada ${r2.status}`);
  let soPdf = false;
  if (r2.status === 200) {
    const j = json(r2.corpo) as { fiscal_documents?: { id?: string; file_type?: string; filename?: string }[] } | null;
    const docs = Array.isArray(j?.fiscal_documents) ? j!.fiscal_documents! : [];
    const doc = docs.find((d) => /xml/i.test(String(d.file_type ?? "")) || /\.xml$/i.test(String(d.filename ?? "")));
    soPdf = !doc && docs.length > 0;
    if (doc?.id) {
      const x = await pegar(token, `/packs/${encodeURIComponent(pacote)}/fiscal_documents/${encodeURIComponent(doc.id)}`);
      tentativas.push(`arquivo ${x.status}`);
      const nota = x.status === 200 ? lerNotaFiscalXml(x.corpo) : null;
      if (nota) return { ok: true, nota: { ...nota, origem: "anexada" } };
    }
  }
  console.log("nota fiscal ML sem XML", orderId, tentativas.join(" | "));
  return {
    ok: false,
    motivo: "sem_nota",
    mensagem: soPdf
      ? "A nota desta venda foi anexada só em PDF. Para ler os valores, anexe também o XML."
      : "Não encontrei a nota fiscal desta venda no Mercado Livre. Ela aparece aqui quando é emitida pelo emissor do Mercado Livre ou quando o XML é anexado na venda.",
  };
}

type Arquivo = { status: number; dados: ArrayBuffer | null };

// GET de arquivo (o PDF da nota) na API do Mercado Livre
async function pegarArquivo(token: string, caminhoOuUrl: string): Promise<Arquivo> {
  const url = caminhoOuUrl.startsWith("http") ? caminhoOuUrl : `${ML_API}${caminhoOuUrl}`;
  if (!url.startsWith(ML_API)) return { status: 0, dados: null }; // o token só vai para a API do Mercado Livre
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    return { status: res.status, dados: res.ok ? await res.arrayBuffer() : null };
  } catch {
    return { status: 0, dados: null };
  }
}

// Só aceita o que for de fato um PDF (começa com %PDF)
const ehPdf = (a: Arquivo): a is { status: number; dados: ArrayBuffer } =>
  !!a.dados && a.dados.byteLength > 5 && String.fromCharCode.apply(null, Array.from(new Uint8Array(a.dados, 0, 4))) === "%PDF";

export type RespostaPdfNota = { ok: true; pdf: ArrayBuffer } | { ok: false; mensagem: string };

// PDF (DANFE) da nota fiscal de um pedido do Mercado Livre, o que o próprio Mercado Livre guarda:
// 1) do emissor dele; 2) o PDF anexado na venda ou o que ele gera quando só o XML é anexado.
export async function pdfNotaML(storeId: string, conta: string, orderId: string): Promise<RespostaPdfNota> {
  const token = await getAccessToken(storeId, conta);
  if (!token) return { ok: false, mensagem: "A conta do Mercado Livre desta venda não está conectada. Reconecte em Integrações." };
  const tentativas: string[] = [];
  let pedido: { pack_id?: number | string | null; shipping?: { id?: number | string | null }; seller?: { id?: number | string } } = {};
  try {
    pedido = await mlGet(token, `/orders/${encodeURIComponent(orderId)}`);
  } catch (e) {
    tentativas.push(`pedido: ${e instanceof Error ? e.message : "erro"}`);
  }
  const vendedor = String(pedido.seller?.id ?? conta);
  const envio = pedido.shipping?.id ? String(pedido.shipping.id) : "";

  const caminhos = [`/users/${vendedor}/invoices/orders/${encodeURIComponent(orderId)}`];
  if (envio) caminhos.push(`/users/${vendedor}/invoices/shipments/${envio}`);
  for (const c of caminhos) {
    const r = await pegar(token, c);
    tentativas.push(`${c.indexOf("/shipments/") > 0 ? "emissor/envio" : "emissor/pedido"} ${r.status}`);
    if (r.status !== 200) continue;
    const inv = primeiraNota(json(r.corpo));
    if (!inv) continue;
    const locais: string[] = [];
    const danfe = inv.danfe_location ?? inv.attributes?.danfe_location;
    if (danfe && (danfe.startsWith(ML_API) || danfe.startsWith("/users/"))) locais.push(danfe);
    if (inv.id != null) {
      const id = encodeURIComponent(String(inv.id));
      locais.push(`/users/${vendedor}/invoices/documents/pdf/${id}`, `/users/${vendedor}/invoices/documents/pdf/${id}/authorized`);
    }
    for (const l of locais) {
      const a = await pegarArquivo(token, l);
      tentativas.push(`pdf ${a.status}`);
      if (ehPdf(a)) return { ok: true, pdf: a.dados };
    }
  }

  const pacote = String(pedido.pack_id ?? orderId);
  const r2 = await pegar(token, `/packs/${encodeURIComponent(pacote)}/fiscal_documents`);
  tentativas.push(`anexada ${r2.status}`);
  if (r2.status === 200) {
    const j = json(r2.corpo) as { fiscal_documents?: { id?: string; file_type?: string; filename?: string }[] } | null;
    const docs = Array.isArray(j?.fiscal_documents) ? j!.fiscal_documents! : [];
    const pdfs = docs.filter((d) => d.id && (/pdf/i.test(String(d.file_type ?? "")) || /\.pdf$/i.test(String(d.filename ?? ""))));
    for (const d of pdfs.slice(0, 2)) {
      const a = await pegarArquivo(token, `/packs/${encodeURIComponent(pacote)}/fiscal_documents/${encodeURIComponent(String(d.id))}`);
      tentativas.push(`arquivo ${a.status}`);
      if (ehPdf(a)) return { ok: true, pdf: a.dados };
    }
  }
  console.log("nota fiscal ML sem PDF", orderId, tentativas.join(" | "));
  return { ok: false, mensagem: "Não encontrei o PDF desta nota no Mercado Livre. Ele existe quando a nota é emitida pelo emissor do Mercado Livre ou anexada na venda." };
}
