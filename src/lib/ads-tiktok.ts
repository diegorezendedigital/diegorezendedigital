// Regras do painel de ADS da TikTok (GMV Max): números, datas, status e junção das campanhas.
// Não usa nada de servidor: a tela e a API usam o mesmo código (e dá para testar sozinho).

export type TipoCampanha = "produto" | "live" | "";

// Uma campanha como a tela mostra. Número null = a TikTok não informou (a tela escreve "—").
export type Campanha = {
  id: string;
  nome: string;
  loja: string; // nome da loja da TikTok Shop (vazio quando não se sabe)
  tipo: TipoCampanha;
  status: string; // operation_status da TikTok: ENABLE | DISABLE | DELETE (vazio quando não veio)
  situacao: string; // secondary_status da TikTok (ex.: orçamento esgotado), quando veio
  orcamento: number | null;
  roasMeta: number | null;
  gasto: number | null;
  pedidos: number | null;
  receita: number | null;
  roas: number | null; // receita ÷ gasto
  custoPorPedido: number | null;
};

export type Totais = { gasto: number; pedidos: number; receita: number; roas: number | null; custoPorPedido: number | null };

export type PeriodoId = "hoje" | "ontem" | "7d" | "30d" | "mes";
export const PERIODOS_ADS: { id: PeriodoId; nome: string }[] = [
  { id: "hoje", nome: "Hoje" },
  { id: "ontem", nome: "Ontem" },
  { id: "7d", nome: "7 dias" },
  { id: "30d", nome: "30 dias" },
  { id: "mes", nome: "Mês" },
];
export const ehPeriodoAds = (v: unknown): v is PeriodoId => PERIODOS_ADS.some((p) => p.id === v);

export type ContaResumo = { advertiser_id: string; nome: string; moeda: string; fuso: string; status: string; saldo: number | null };
export type ResumoAds = {
  conta: ContaResumo;
  hoje: string; // AAAA-MM-DD no fuso da conta de anúncios
  periodo: { id: PeriodoId; de: string; ate: string };
  totaisHoje: Totais | null; // null = não consegui ler o relatório
  totaisPeriodo: Totais | null;
  campanhas: Campanha[]; // números do período escolhido
  lojas: { id: string; nome: string }[];
  avisos: string[]; // problemas em linguagem simples
  tecnico: string[]; // uma linha por chamada feita à TikTok (para "Copiar relatório")
  geradoEm: string; // ISO
};

// ---------- números e textos ----------

export function numero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let t = v.trim();
  if (!t || t === "-" || t === "--") return null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, ""); // 1,234.56
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, "").replace(",", "."); // 1.234,56
  else if (/^-?\d+,\d+$/.test(t)) t = t.replace(",", "."); // 12,5
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");

export function moedaAds(v: number | null | undefined, codigo = "BRL"): string {
  if (v == null || !Number.isFinite(v)) return "—";
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: codigo || "BRL" }).format(v);
  } catch {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
  }
}

export const roasTxt = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2).replace(".", ",")}x`);
export const inteiroTxt = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(v));

// ---------- datas ----------

export function somarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

// "Hoje" no fuso da conta de anúncios (a TikTok fecha os dias nesse fuso). Fuso inválido ou vazio: horário de Brasília.
export function diaNoFuso(fuso: string | null | undefined, agora = Date.now()): string {
  for (const tz of [fuso, "America/Sao_Paulo"]) {
    if (!tz) continue;
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(agora));
    } catch {
      /* fuso que o navegador não conhece: tenta o próximo */
    }
  }
  return new Date(agora).toISOString().slice(0, 10);
}

export function intervaloAds(p: PeriodoId, hoje: string): { de: string; ate: string } {
  switch (p) {
    case "ontem": {
      const d = somarDias(hoje, -1);
      return { de: d, ate: d };
    }
    case "7d":
      return { de: somarDias(hoje, -6), ate: hoje };
    case "30d":
      return { de: somarDias(hoje, -29), ate: hoje };
    case "mes":
      return { de: `${hoje.slice(0, 8)}01`, ate: hoje };
    default:
      return { de: hoje, ate: hoje };
  }
}

const curto = (d: string) => d.split("-").reverse().slice(0, 2).join("/"); // 15/12
export const dataCurta = curto;
export const rotuloPeriodo = (de: string, ate: string): string => (de === ate ? curto(de) : `${curto(de)} a ${curto(ate)}`);

// ---------- status ----------

export type TomStatus = "verde" | "cinza" | "ambar";
export function rotuloStatus(status: string, situacao = ""): { texto: string; tom: TomStatus } {
  const sit = situacao.toUpperCase();
  const st = status.toUpperCase();
  if (st === "DELETE" || /DELETE/.test(sit)) return { texto: "Excluída", tom: "cinza" };
  if (/BUDGET_EXCEED/.test(sit)) return { texto: "Sem orçamento", tom: "ambar" };
  if (/BALANCE|FUND/.test(sit)) return { texto: "Sem saldo", tom: "ambar" };
  if (/NOT_START/.test(sit)) return { texto: "Vai começar", tom: "cinza" };
  if (/TIME_DONE|ENDED/.test(sit)) return { texto: "Encerrada", tom: "cinza" };
  if (st === "DISABLE" || /DISABLE/.test(sit)) return { texto: "Pausada", tom: "cinza" };
  if (st === "ENABLE") return { texto: "Ativa", tom: "verde" };
  return { texto: "—", tom: "cinza" };
}
// A ação que o botão oferece (só quando se sabe o estado de verdade)
export const acaoDaCampanha = (status: string): "pausar" | "ativar" | null => (status.toUpperCase() === "ENABLE" ? "pausar" : status.toUpperCase() === "DISABLE" ? "ativar" : null);

// ---------- leitura das respostas da TikTok ----------

export type LinhaRelatorio = { dimensions?: Record<string, unknown>; metrics?: Record<string, unknown> };
export type NumerosCampanha = {
  id: string;
  nome: string;
  status: string;
  situacao: string;
  orcamento: number | null;
  roasMeta: number | null;
  gasto: number | null;
  pedidos: number | null;
  receita: number | null;
  roiApi: number | null;
  loja: string;
};

// Uma linha de /gmv_max/report/get/ (nível campanha). Os nomes dos campos vêm da documentação da TikTok.
export function lerLinhaRelatorio(l: LinhaRelatorio, loja = ""): NumerosCampanha | null {
  const d = l.dimensions ?? {};
  const m = l.metrics ?? {};
  const id = texto(d.campaign_id) || texto(m.campaign_id);
  if (!id) return null;
  return {
    id,
    nome: texto(m.campaign_name) || texto(d.campaign_name),
    status: (texto(m.operation_status) || texto(d.operation_status)).toUpperCase(),
    situacao: texto(m.secondary_status),
    orcamento: numero(m.budget) ?? numero(m.max_delivery_budget) ?? numero(m.target_roi_budget),
    roasMeta: numero(m.roas_bid),
    gasto: numero(m.cost) ?? numero(m.net_cost) ?? numero(m.spend),
    pedidos: numero(m.orders),
    receita: numero(m.gross_revenue),
    roiApi: numero(m.roi),
    loja,
  };
}

export type ItemLista = { id: string; nome: string; status: string; situacao: string; orcamento: number | null; roasMeta: number | null; tipo: TipoCampanha };

// Um item de /campaign/get/ (lista de campanhas da conta)
export function lerItemLista(x: Record<string, unknown>): ItemLista | null {
  const id = texto(x.campaign_id);
  if (!id) return null;
  const tipoTxt = `${texto(x.gmv_max_promotion_type)} ${texto(x.shopping_ads_type)}`.toUpperCase();
  return {
    id,
    nome: texto(x.campaign_name),
    status: texto(x.operation_status).toUpperCase(),
    situacao: texto(x.secondary_status),
    orcamento: numero(x.budget) ?? numero(x.max_delivery_budget),
    roasMeta: numero(x.roas_bid),
    tipo: /LIVE/.test(tipoTxt) ? "live" : /PRODUCT/.test(tipoTxt) ? "produto" : "",
  };
}

const soma = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
const razao = (a: number | null, b: number | null) => (a != null && b != null && b > 0 ? a / b : null);

// Junta a lista de campanhas (nome, status, orçamento) com o relatório (gasto, pedidos, receita).
// relatorioOk: o relatório foi lido; campanha da lista que não aparece nele não teve movimento (zeros).
// Sem relatório, os números ficam "—" em vez de zero (para não parecer que não gastou).
export function juntarCampanhas(o: { lista: ItemLista[]; linhas: NumerosCampanha[]; relatorioOk: boolean; listaCompleta: boolean }): Campanha[] {
  const mapa = new Map<string, Campanha & { roiApi: number | null }>();
  const novo = (id: string): Campanha & { roiApi: number | null } => ({
    id, nome: "", loja: "", tipo: "", status: "", situacao: "", orcamento: null, roasMeta: null,
    gasto: null, pedidos: null, receita: null, roas: null, custoPorPedido: null, roiApi: null,
  });
  for (const l of o.linhas) {
    const c = mapa.get(l.id) ?? novo(l.id);
    c.nome = c.nome || l.nome;
    c.status = c.status || l.status;
    c.situacao = c.situacao || l.situacao;
    c.orcamento = c.orcamento ?? l.orcamento;
    c.roasMeta = c.roasMeta ?? l.roasMeta;
    c.loja = c.loja || l.loja;
    c.gasto = soma(c.gasto, l.gasto);
    c.pedidos = soma(c.pedidos, l.pedidos);
    c.receita = soma(c.receita, l.receita);
    c.roiApi = c.roiApi ?? l.roiApi;
    mapa.set(l.id, c);
  }
  for (const it of o.lista) {
    let c = mapa.get(it.id);
    if (!c) {
      if (!o.listaCompleta) continue; // lista que pode misturar campanhas de outro tipo: só enriquece o que já está no relatório
      c = novo(it.id);
      if (o.relatorioOk) Object.assign(c, { gasto: 0, pedidos: 0, receita: 0 });
      mapa.set(it.id, c);
    }
    c.nome = it.nome || c.nome;
    c.status = it.status || c.status;
    c.situacao = it.situacao || c.situacao;
    c.orcamento = it.orcamento ?? c.orcamento;
    c.roasMeta = it.roasMeta ?? c.roasMeta;
    c.tipo = it.tipo || c.tipo;
  }
  const lista: Campanha[] = [];
  for (const c of Array.from(mapa.values())) {
    const { roiApi, ...resto } = c;
    let roas = razao(c.receita, c.gasto); // receita ÷ gasto; sem gasto não há ROAS
    if (roas == null && c.gasto !== 0) roas = roiApi; // sem receita ou gasto no relatório: usa o ROI que a própria TikTok informou
    lista.push({ ...resto, nome: c.nome || `Campanha …${c.id.slice(-6)}`, roas, custoPorPedido: razao(c.gasto, c.pedidos) });
  }
  return lista.sort((a, b) => (b.gasto ?? -1) - (a.gasto ?? -1) || a.nome.localeCompare(b.nome, "pt-BR"));
}

export function somarCampanhas(c: Campanha[]): Totais {
  let gasto = 0;
  let pedidos = 0;
  let receita = 0;
  for (const x of c) {
    gasto += x.gasto ?? 0;
    pedidos += x.pedidos ?? 0;
    receita += x.receita ?? 0;
  }
  return { gasto, pedidos, receita, roas: razao(receita, gasto), custoPorPedido: razao(gasto, pedidos) };
}

// Procura, em qualquer lugar da resposta, o objeto da conta de anúncios e devolve o saldo (formatos diferentes de endpoint para endpoint)
export function saldoDaResposta(dados: unknown, advertiserId: string): number | null {
  const visitar = (v: unknown, nivel: number): number | null => {
    if (nivel > 6 || v == null || typeof v !== "object") return null;
    if (Array.isArray(v)) {
      for (const x of v) {
        const r = visitar(x, nivel + 1);
        if (r != null) return r;
      }
      return null;
    }
    const o = v as Record<string, unknown>;
    if (texto(o.advertiser_id) === advertiserId) {
      const s = numero(o.valid_account_balance) ?? numero(o.account_balance) ?? numero(o.balance);
      if (s != null) return s;
    }
    for (const x of Object.values(o)) {
      const r = visitar(x, nivel + 1);
      if (r != null) return r;
    }
    return null;
  };
  return visitar(dados, 0);
}
