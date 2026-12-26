// PDF da aba "Todos de uma vez" da calculadora: o produto, as fotos do anúncio e, para cada marketplace,
// o preço, as tarifas, o envio, o imposto, a sobra e a margem. Gerado no navegador (jsPDF, carregado só na hora).

export type LinhaPdf = {
  nome: string;
  cor: string; // cor do marketplace, só no marcador da linha
  preco: number | null; // null: não chega na margem com essas taxas
  comissaoTarifa: number;
  envio: number | null; // null: sem envio nesta conta
  afiliado: number;
  ads: number;
  imposto: number;
  custo: number; // custo do produto + custo extra
  sobra: number;
  margem: number;
  nota: string;
};

export type DadosPdf = {
  empresa: string; // nome no topo (a empresa de quem gera); vazio = sem nome
  produto: string;
  sku: string;
  resumo: string; // custo, imposto, peso...
  meta: string; // "Mesma margem em todos: 15%" ou "Mesmo preço em todos: R$ 59,90"
  linhas: LinhaPdf[];
  fotos: string[]; // JPEG em data URL (até 4)
  geradoEm: Date;
};

// jsPDF usa as fontes padrão do PDF (Latin-1): sem travessão nem espaço fino, que viram sinais estranhos
const limpo = (t: string) =>
  t
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, "...");

const valor = (v: number) => limpo(v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const porcento = (v: number) => `${limpo(v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}%`;

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [148, 163, 184];
}

// Tons do app: texto quase preto, cinzas para o resto; cor só no marcador do marketplace e na margem
const TINTA: [number, number, number] = [15, 23, 42]; // slate-900
const TEXTO: [number, number, number] = [51, 65, 85]; // slate-700
const APAGADO: [number, number, number] = [100, 116, 139]; // slate-500
const LINHA: [number, number, number] = [226, 232, 240]; // slate-200
const FUNDO: [number, number, number] = [241, 245, 249]; // slate-100
const VERDE: [number, number, number] = [4, 120, 87]; // emerald-700
const VERMELHO: [number, number, number] = [185, 28, 28]; // red-700

export async function pdfMargens(d: DadosPdf): Promise<ArrayBuffer> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const L = 14; // margem
  const W = 210 - 2 * L;
  const ALTURA_UTIL = 297 - 20;
  let y = 16;

  const texto = (t: string, x: number, yy: number, o: { tam?: number; negrito?: boolean; cor?: [number, number, number]; direita?: boolean; largura?: number } = {}) => {
    doc.setFont("helvetica", o.negrito ? "bold" : "normal");
    doc.setFontSize(o.tam ?? 9);
    doc.setTextColor(...(o.cor ?? TEXTO));
    const linhas = o.largura ? (doc.splitTextToSize(limpo(t), o.largura) as string[]) : [limpo(t)];
    doc.text(linhas, x, yy, o.direita ? { align: "right" } : undefined);
    return linhas.length;
  };

  // Topo: empresa e data
  const data = d.geradoEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  if (d.empresa.trim()) texto(d.empresa.trim(), L, y, { tam: 9, negrito: true, cor: TEXTO, largura: W - 45 });
  texto(`Gerado em ${data}`, L + W, y, { tam: 8, cor: APAGADO, direita: true });
  y += 9;
  texto("Preço e margem por marketplace", L, y, { tam: 17, negrito: true, cor: TINTA });
  y += 9;

  // Produto
  const nLinhas = texto(d.produto || "Produto sem nome", L, y, { tam: 12, negrito: true, cor: TINTA, largura: W });
  y += 5.2 * Math.min(nLinhas, 3) + 0.6;
  const sub = [d.sku ? `SKU ${d.sku}` : "", d.resumo].filter(Boolean).join("   ");
  if (sub) {
    const n = texto(sub, L, y, { tam: 8.5, cor: APAGADO, largura: W });
    y += 4.2 * n;
  }
  texto(d.meta, L, y + 0.6, { tam: 9, negrito: true, cor: TEXTO, largura: W });
  y += 7;

  // Fotos do anúncio: até 4 lado a lado, inteiras dentro do quadro
  const fotos = d.fotos.slice(0, 4);
  if (fotos.length) {
    const lado = 40;
    const vao = (W - 4 * lado) / 3;
    fotos.forEach((src, i) => {
      const x = L + i * (lado + vao);
      doc.setDrawColor(...LINHA);
      doc.setLineWidth(0.3);
      doc.roundedRect(x, y, lado, lado, 2, 2, "S");
      try {
        const p = doc.getImageProperties(src);
        const esc = Math.min((lado - 4) / p.width, (lado - 4) / p.height);
        const w = p.width * esc;
        const h = p.height * esc;
        doc.addImage(src, "JPEG", x + (lado - w) / 2, y + (lado - h) / 2, w, h, undefined, "MEDIUM");
      } catch {
        texto("Foto indisponível", x + lado / 2, y + lado / 2, { tam: 7, cor: APAGADO, direita: false });
      }
    });
    y += lado + 8;
  }

  // Tabela
  const col = [
    { t: "Marketplace", w: 32 },
    { t: "Preço", w: 19 },
    { t: "Comissão\ne tarifas", w: 21 },
    { t: "Envio", w: 15 },
    { t: "Afiliado", w: 16 },
    { t: "Ads", w: 15 },
    { t: "Imposto", w: 16 },
    { t: "Custo", w: 16 },
    { t: "Sobra", w: 16 },
    { t: "Margem", w: 16 },
  ];
  const xs: number[] = [];
  col.reduce((x, c) => {
    xs.push(x);
    return x + c.w;
  }, L);

  texto("Valores em reais (R$) por venda", L, y - 1.5, { tam: 7.5, cor: APAGADO });
  y += 1;
  const cabecalho = () => {
    doc.setFillColor(...FUNDO);
    doc.rect(L, y, W, 10, "F");
    col.forEach((c, i) => {
      const partes = c.t.split("\n");
      const yy = partes.length > 1 ? y + 4.2 : y + 6.2;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...APAGADO);
      if (i === 0) doc.text(partes, xs[i] + 2, yy);
      else doc.text(partes, xs[i] + c.w - 2, yy, { align: "right" });
    });
    y += 10;
  };
  cabecalho();

  d.linhas.forEach((l) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    const notas = l.nota ? (doc.splitTextToSize(limpo(l.nota), W - 8) as string[]).slice(0, 2) : [];
    const alt = 8.5 + notas.length * 3.4;
    if (y + alt > ALTURA_UTIL) {
      doc.addPage();
      y = 16;
      cabecalho();
    }
    const base = y + 5.6;
    doc.setFillColor(...rgb(l.cor));
    doc.circle(xs[0] + 3.2, base - 1.2, 1.5, "F");
    texto(l.nome, xs[0] + 6.5, base, { tam: 9, negrito: true, cor: TINTA });
    const celula = (i: number, v: string, o: { negrito?: boolean; cor?: [number, number, number] } = {}) =>
      texto(v, xs[i] + col[i].w - 2, base, { tam: 8.5, direita: true, negrito: o.negrito, cor: o.cor ?? TEXTO });
    if (l.preco == null) {
      texto("Não chega na margem com essas tarifas", xs[1] + 2, base, { tam: 8.5, cor: VERMELHO });
    } else {
      celula(1, valor(l.preco), { negrito: true, cor: TINTA });
      celula(2, valor(l.comissaoTarifa));
      celula(3, l.envio == null ? "-" : valor(l.envio));
      celula(4, l.afiliado > 0.004 ? valor(l.afiliado) : "-");
      celula(5, l.ads > 0.004 ? valor(l.ads) : "-");
      celula(6, valor(l.imposto));
      celula(7, valor(l.custo));
      celula(8, valor(l.sobra), { negrito: true, cor: TINTA });
      celula(9, porcento(l.margem), { negrito: true, cor: l.sobra < 0 ? VERMELHO : VERDE });
    }
    notas.forEach((n, k) => texto(n, xs[0] + 6.5, base + 4 + k * 3.4, { tam: 7, cor: APAGADO }));
    y += alt;
    doc.setDrawColor(...LINHA);
    doc.setLineWidth(0.2);
    doc.line(L, y, L + W, y);
  });

  // Como ler e de onde vêm os números
  y += 6;
  if (y > ALTURA_UTIL - 14) {
    doc.addPage();
    y = 16;
  }
  const n1 = texto(
    "Preço: o que o comprador paga. Sobra: o que fica depois do custo, das tarifas do marketplace, do envio, do afiliado, dos ads e do imposto. Margem: sobra dividida pelo preço.",
    L,
    y,
    { tam: 7.5, cor: APAGADO, largura: W },
  );
  y += 3.4 * n1 + 1.5;
  texto(
    "Comissões e tarifas de referência de cada marketplace: podem variar por categoria, campanha e reputação. O imposto é calculado como porcentagem sobre o preço de venda.",
    L,
    y,
    { tam: 7.5, cor: APAGADO, largura: W },
  );

  // Rodapé com número da página
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    texto(`${i}/${paginas}`, L + W, 290, { tam: 7.5, cor: APAGADO, direita: true });
  }
  return doc.output("arraybuffer");
}
