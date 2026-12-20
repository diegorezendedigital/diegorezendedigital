// Leitura do "Shopee Picking List" (PDF FBSIN do Shopee Fulfillment).
// A tabela traz SKU do vendedor, Shopee SKU ID, nome, variação, SKU do armazém e quantidade aprovada.

import { lerPdf, type TrechoTexto } from "@/lib/pdf-leitura";

export interface ItemShopee {
  skuVendedor: string;
  /** Shopee SKU ID inteiro (o PDF quebra em duas linhas): é o código de barras da etiqueta. */
  idShopee: string;
  nome: string;
  variacao: string;
  skuArmazem: string;
  unidades: number | null;
}

export interface InboundShopee {
  /** ID de envio (ASN ID), ex.: INBRFSP12610280151. */
  asn: string;
  totalNoCabecalho: number | null;
  itens: ItemShopee[];
  avisos: string[];
}

const sem = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

/** Junta runs vizinhos (a fonte quebra "V" + "ariação"). */
function juntar(ts: TrechoTexto[]): TrechoTexto[] {
  const ord = ts.slice().sort((a, b) => a.x - b.x);
  const out: TrechoTexto[] = [];
  for (const t of ord) {
    const u = out[out.length - 1];
    if (u && Math.abs(u.y - t.y) < 1 && t.x - u.x1 < 2) {
      u.texto += t.texto;
      u.x1 = t.x1;
    } else out.push({ ...t });
  }
  return out;
}

export function lerInboundShopee(bytes: Uint8Array): InboundShopee {
  const leitura = lerPdf(bytes);
  const avisos = [...leitura.avisos];
  const itens: ItemShopee[] = [];
  let asn = "";
  let total: number | null = null;
  let colunas: number[] | null = null;

  for (const pg of leitura.paginas) {
    const todos = pg.trechos.filter((t) => t.texto.trim());
    const texto = todos.map((t) => t.texto).join(" ");
    if (!asn) {
      const m = /\b(INB[A-Z0-9]{8,})\b/.exec(texto);
      if (m) asn = m[1];
    }
    const cab = todos.find((t) => /^SHOPEE SKU ID/.test(sem(t.texto.trim())));
    if (cab) {
      const linha = juntar(todos.filter((t) => Math.abs(t.y - cab.y) < 2));
      colunas = linha.map((t) => t.x).sort((a, b) => a - b);
    }
    if (!colunas || !cab && !itens.length) continue;
    const yCab = cab ? cab.y : pg.altura;
    // fim da tabela: "Notas"
    const fim = todos.find((t) => /^NOTAS/.test(sem(t.texto.trim())) && t.y < yCab - 20);
    const yFim = fim ? fim.y + 6 : 0;
    if (fim) {
      const linhaFim = todos
        .filter((t) => Math.abs(t.y - fim.y) < 4)
        .sort((p, q) => p.x - q.x)
        .map((t) => t.texto.trim())
        .join("");
      const m = /TOTAL(\d+)/i.exec(linhaFim);
      if (m) total = parseInt(m[1], 10);
    }
    // colunas: 0 No., 1 SKU vendedor, 2 Shopee SKU ID, 3 nome, 4 variação, 5 armazém, 6 quantidade
    const cs = colunas;
    if (cs.length < 6) {
      avisos.push("Não reconheci as colunas da tabela do PDF.");
      continue;
    }
    const col = (x: number) => {
      let k = 0;
      for (let i = 0; i < cs.length; i++) if (x >= cs[i] - 2) k = i;
      return k;
    };
    const dados = todos.filter((t) => t.y < yCab - 36 && t.y > yFim);
    const base = cs.length === 7 ? 1 : 0;
    const ancoras = dados.filter((t) => col(t.x) === base).sort((a, b) => b.y - a.y);
    ancoras.forEach((a, i) => {
      const topo = a.y + 3;
      const piso = i + 1 < ancoras.length ? ancoras[i + 1].y + 3 : yFim;
      const faixa = dados.filter((t) => t.y <= topo && t.y > piso).sort((p, q) => q.y - p.y || p.x - q.x);
      const campo = (c: number, sep: string) =>
        faixa
          .filter((t) => col(t.x) === c + base)
          .map((t) => t.texto.trim())
          .join(sep)
          .replace(/\s+/g, " ")
          .trim();
      const unid = campo(5, "").replace(/\D/g, "");
      itens.push({
        skuVendedor: campo(0, ""),
        idShopee: campo(1, ""),
        nome: campo(2, " "),
        variacao: campo(3, " "),
        skuArmazem: campo(4, ""),
        unidades: unid ? parseInt(unid, 10) : null,
      });
    });
  }
  const soma = itens.reduce((s, i) => s + (i.unidades ?? 0), 0);
  if (total !== null && itens.length && soma !== total) avisos.push(`A soma das quantidades (${soma}) é diferente do total do PDF (${total}). Confira os produtos.`);
  if (itens.some((i) => i.unidades === null)) avisos.push("Algum produto veio sem quantidade. Preencha a coluna Etiquetas.");
  return { asn, totalNoCabecalho: total, itens, avisos };
}
