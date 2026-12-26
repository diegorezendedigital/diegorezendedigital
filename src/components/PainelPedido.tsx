"use client";
import EtiquetaEnvio from "@/components/EtiquetaEnvio";
import type { SituacaoEnvio } from "@/lib/envio";

import { useEffect, useRef, useState } from "react";
import MarcaMP from "@/components/MarcaMP";
import EtiquetaAfiliado from "@/components/EtiquetaAfiliado";
import { situacaoAfiliado } from "@/lib/criador";
import { brl, pct } from "@/lib/types";
import { CANAIS, faixaDoPreco, type Canal } from "@/lib/taxas-publicas";
import { apiArquivo, apiFetch } from "@/lib/supabase/client";
import { freteNaNotaML } from "@/lib/nota-fiscal";
import type { NotaFiscal, RespostaNota } from "@/lib/nota-fiscal";
import type { RespostaExtrato } from "@/lib/extrato";

// Painel lateral da tela de Pedidos: tudo de um pedido (itens, conta da venda até o que sobrou, origem e frete do comprador)
// e a edição do custo de cada item. Abre ao clicar no pedido na tabela; fecha no X, no fundo escuro ou com Esc.

const NOME_MP: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" };

export type ItemPainel = {
  id: string;
  produto: string;
  sku: string;
  qtd: number;
  preco: number;
  custo: number;
  sobra: number;
  margem: number;
  manual: boolean;
  comissao: number; // total cobrado no item, já com o afiliado
  comissaoPadrao: number; // parte percentual pela tabela (Shopee e TikTok Shop)
  taxaFixa: number; // parte fixa por unidade (R$), pela tabela
  afiliado: number;
  afiliadoPct: number;
};

export type PedidoDoPainel<I extends ItemPainel> = {
  mp: string;
  pedido: string;
  pedidosML: string[];
  data: string;
  uf: string;
  itens: I[];
  preco: number;
  comissao: number; // total cobrado, já com a parte do afiliado
  comissaoPadrao: number;
  taxaFixa: number;
  afiliado: number;
  origem: string;
  criador: string;
  frete: number;
  freteComprador: number;
  impostos: number;
  custo: number;
  sobra: number;
  margem: number;
  roi: number | null;
  cliente?: string; // nome do cliente (da nota fiscal, quando lida, ou do marketplace)
  envio?: SituacaoEnvio | null; // situação de envio lida na sincronização (null: o marketplace ainda não informou)
  envioDetalhe?: string;
  envioEm?: string;
};

type Props<I extends ItemPainel> = {
  pedido: PedidoDoPainel<I>;
  loja: string;
  onFechar: () => void;
  retorno?: { ok: boolean; texto: string } | null; // resposta do último "Salvar custo"
  edicao: { id: string | null; valor: string; senha: string; salvando: boolean };
  onEditar: (i: I) => void;
  onCancelar: () => void;
  onValor: (v: string) => void;
  onSenha: (v: string) => void;
  onSalvar: (i: I) => void;
  onNota?: (r: RespostaNota) => void; // a nota lida aqui, para a tabela de pedidos
};

type LinhaConta = { id?: "comissao"; rotulo: string; valor: string; pct: string; nota?: string; tipo: "base" | "menos" | "total" | "final" };

const pctDe = (parte: number, base: number) => (base > 0 ? `${((parte / base) * 100).toFixed(1).replace(".", ",")}%` : "—");
const taxaTxt = (v: number) => (Number.isInteger(v) ? `${v}%` : pct(v));

const CANAL: Record<string, Canal | undefined> = {
  mercado_livre: CANAIS.find((c) => c.id === "mercado_livre"),
  shopee: CANAIS.find((c) => c.id === "shopee"),
  tiktok_shop: CANAIS.find((c) => c.id === "tiktok_shop"),
};

// "itens de R$ 100,00 a R$ 199,99": a faixa da tabela em que o preço de 1 unidade cai
function faixaTexto(canal: Canal, unit: number): string {
  const i = canal.faixas.findIndex((f) => unit <= f.ate);
  const k = i < 0 ? canal.faixas.length - 1 : i;
  const f = canal.faixas[k];
  const anterior = k > 0 ? canal.faixas[k - 1].ate : 0;
  if (k === 0) return `itens até ${brl(f.ate)}`;
  if (f.ate === Infinity) return `itens a partir de ${brl(anterior + 0.01)}`;
  return `itens de ${brl(anterior + 0.01)} a ${brl(f.ate)}`;
}

// Divide a comissão de cada item em partes que somam exatamente o que o marketplace cobrou
function partesDoItem(mp: string, i: ItemPainel) {
  const canal = CANAL[mp];
  const plat = Math.max(0, i.comissao - i.afiliado);
  const unit = i.preco / Math.max(1, i.qtd);
  const faixa = canal ? faixaDoPreco(canal, unit) : null;
  if (mp === "mercado_livre") {
    // O ML informa só a tarifa total; o custo fixo por unidade segue a tabela (só abaixo de R$ 79)
    const fixoTabela = faixa ? (faixa.fixa === "metade" ? unit / 2 : faixa.fixa) * i.qtd : 0;
    const fixa = Math.min(fixoTabela, plat);
    return { plat, fixa, percentual: plat - fixa, outras: 0, tabelaPct: null as number | null, fixoUnit: fixoTabela / Math.max(1, i.qtd), unit, canal, faixa };
  }
  // Parte fixa gravada na venda; venda antiga sem ela usa a tabela da faixa
  const fixaBase = i.taxaFixa > 0 ? i.taxaFixa : faixa ? (faixa.fixa === "metade" ? unit / 2 : faixa.fixa) * i.qtd : 0;
  const fixa = Math.min(fixaBase, plat);
  const percentual = Math.min(Math.max(0, i.comissaoPadrao), plat - fixa);
  return { plat, fixa, percentual, outras: plat - fixa - percentual, tabelaPct: faixa ? faixa.comissao : null, fixoUnit: fixaBase / Math.max(1, i.qtd), unit, canal, faixa };
}

const OUTRAS: Record<string, string> = {
  shopee: "Taxa de serviço, de transação e cupom do vendedor, quando houver",
  tiktok_shop: "Taxas de transação e de serviços, quando houver",
};
const FONTE: Record<string, string> = {
  shopee:
    "O total vem do extrato do pedido na Shopee (quando ela já liberou) ou, antes disso, da tabela de taxas. A divisão entre percentual, taxa fixa e outras taxas é calculada pela tabela da Shopee para o preço de cada item.",
  tiktok_shop:
    "O total vem do extrato financeiro da TikTok Shop (estimado até o pedido ser liquidado) ou, sem extrato, da tabela de taxas. A divisão entre percentual, tarifa fixa e outras taxas é calculada pela tabela da TikTok Shop para o preço de cada item.",
  mercado_livre:
    "O total é a tarifa de venda que o Mercado Livre informa no pedido. O percentual depende do tipo de anúncio (Clássico ou Premium) e da categoria; o custo fixo por unidade segue a tabela do Mercado Livre.",
};
const numero = (txt: string) => Number(txt.replace(/\./g, "").replace(",", "."));
// Extrato já buscado nesta sessão (10 minutos), para não chamar o marketplace de novo ao reabrir o mesmo pedido
const cacheExtrato = new Map<string, { quando: number; r: RespostaExtrato }>();
// Nota fiscal já buscada nesta sessão (10 minutos)
const cacheNota = new Map<string, { quando: number; r: RespostaNota }>();
// O que a linha fechada da nota diz quando não deu para ler (o motivo completo aparece ao abrir)
const RESUMO_NOTA: Record<"sem_nota" | "sem_conexao" | "erro", string> = {
  sem_nota: "Nota não encontrada",
  sem_conexao: "Conta desconectada",
  erro: "Não deu para ler agora",
};
// A tabela de pedidos já leu a nota: guarda para o painel abrir com ela, sem buscar de novo
export function guardarNotaLida(ids: string[], r: RespostaNota): void {
  if (r.ok) cacheNota.set(ids.slice().sort().join(","), { quando: Date.now(), r });
}
const NO_MP: Record<string, string> = { mercado_livre: "no Mercado Livre", shopee: "na Shopee", tiktok_shop: "na TikTok Shop" };
const DO_MP: Record<string, string> = { mercado_livre: "do Mercado Livre", shopee: "da Shopee", tiktok_shop: "da TikTok Shop" };

export default function PainelPedido<I extends ItemPainel>({ pedido: l, loja, onFechar, retorno, edicao, onEditar, onCancelar, onValor, onSenha, onSalvar, onNota }: Props<I>) {
  const fechar = useRef<HTMLButtonElement>(null);
  const aoFechar = useRef(onFechar);
  aoFechar.current = onFechar;
  const [copiado, setCopiado] = useState(false);
  const [verComissao, setVerComissao] = useState(false);
  const [verPadrao, setVerPadrao] = useState(false);
  const [verNota, setVerNota] = useState(false);
  const avisarNota = useRef(onNota);
  avisarNota.current = onNota;

  // Extrato real do pedido no marketplace (busca ao abrir; se falhar, fica a divisão pela tabela)
  const chaveExtrato = l.itens
    .map((i) => i.id)
    .sort()
    .join(",");
  const [extrato, setExtrato] = useState<RespostaExtrato | "carregando">(() => {
    const c = cacheExtrato.get(chaveExtrato);
    return c && Date.now() - c.quando < 10 * 60 * 1000 ? c.r : "carregando";
  });
  useEffect(() => {
    if (!verComissao || extrato !== "carregando") return;
    let vivo = true;
    apiFetch<RespostaExtrato>("/api/vendas/extrato", { method: "POST", body: JSON.stringify({ sale_ids: chaveExtrato.split(",") }) })
      .then((r) => {
        if (r.ok) cacheExtrato.set(chaveExtrato, { quando: Date.now(), r });
        if (vivo) setExtrato(r);
      })
      .catch((e) => {
        if (vivo) setExtrato({ ok: false, motivo: "erro", mensagem: e instanceof Error && e.message ? e.message : "Não deu para buscar o extrato agora." });
      });
    return () => {
      vivo = false;
    };
  }, [chaveExtrato, extrato, verComissao]);

  // Nota fiscal do pedido (Mercado Livre): lida ao abrir o pedido, para a linha já dizer se achou a nota
  const [nota, setNota] = useState<RespostaNota | "carregando">(() => {
    const c = cacheNota.get(chaveExtrato);
    return c && Date.now() - c.quando < 10 * 60 * 1000 ? c.r : "carregando";
  });
  useEffect(() => {
    if ((l.mp !== "mercado_livre" && l.mp !== "shopee") || nota !== "carregando") return;
    let vivo = true;
    apiFetch<RespostaNota>("/api/vendas/nota-fiscal", { method: "POST", body: JSON.stringify({ sale_ids: chaveExtrato.split(",") }) })
      .then((r) => {
        if (r.ok) cacheNota.set(chaveExtrato, { quando: Date.now(), r });
        avisarNota.current?.(r);
        if (vivo) setNota(r);
      })
      .catch((e) => {
        if (vivo) setNota({ ok: false, motivo: "erro", mensagem: e instanceof Error && e.message ? e.message : "Não deu para buscar a nota fiscal agora." });
      });
    return () => {
      vivo = false;
    };
  }, [chaveExtrato, nota, l.mp]);
  const nf: NotaFiscal | null = nota !== "carregando" && nota.ok ? nota.nota : null;
  // Nome do cliente: o destinatário da nota lida agora ou o guardado na venda
  const cliente = (nf?.destinatario || l.cliente || "").trim();

  // PDF (DANFE) da nota, como o Mercado Livre guarda
  const [pdf, setPdf] = useState<{ baixando: boolean; erro: string }>({ baixando: false, erro: "" });
  async function baixarPdf() {
    setPdf({ baixando: true, erro: "" });
    try {
      const arquivo = await apiArquivo("/api/vendas/nota-fiscal/pdf", { method: "POST", body: JSON.stringify({ sale_ids: l.itens.map((i) => i.id) }) });
      const url = URL.createObjectURL(arquivo);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nota-fiscal-${String(nf?.numero || l.pedido).replace(/[^\w-]/g, "")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setPdf({ baixando: false, erro: "" });
    } catch (e) {
      setPdf({ baixando: false, erro: e instanceof Error ? e.message : "Não deu para baixar o PDF agora." });
    }
  }

  // Só ao abrir: foco no X e Esc fecha (a função muda a cada render da página; o ref evita roubar o foco de quem digita)
  useEffect(() => {
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") aoFechar.current();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  const nomeMp = NOME_MP[l.mp] ?? "Marketplace";
  const plataforma = Math.max(0, l.comissao - l.afiliado);
  const repasse = l.preco - l.comissao - l.frete;
  const qtd = l.itens.reduce((t, i) => t + i.qtd, 0);
  const sit = situacaoAfiliado(l);
  const semCusto = l.itens.some((i) => !(i.custo > 0));
  const quando = new Date(l.data).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " às");

  // Comissão pela regra padrão do marketplace (tabela pública por faixa de preço), para comparar com o que foi cobrado
  const canalPadrao = CANAL[l.mp];
  const padrao = canalPadrao
    ? l.itens.reduce(
        (t, i) => {
          const unit = i.preco / Math.max(1, i.qtd);
          const f = faixaDoPreco(canalPadrao, unit);
          return {
            percentual: t.percentual + (i.preco * (f.comissao + (canalPadrao.extraPct ?? 0))) / 100,
            fixa: t.fixa + (f.fixa === "metade" ? unit / 2 : f.fixa) * i.qtd,
          };
        },
        { percentual: 0, fixa: 0 }
      )
    : null;
  const um = l.itens.length === 1 ? l.itens[0] : null;
  const unitUm = um ? um.preco / Math.max(1, um.qtd) : 0;
  const faixaUm = um && canalPadrao ? faixaDoPreco(canalPadrao, unitUm) : null;
  const totalPadrao = padrao ? padrao.percentual + padrao.fixa : 0;
  const difPadrao = plataforma - totalPadrao;

  const conta: LinhaConta[] = [
    { rotulo: "Venda", valor: brl(l.preco), pct: "100%", nota: l.itens.length > 1 ? `Soma dos ${l.itens.length} itens do pacote, sem o frete do comprador` : undefined, tipo: "base" },
    { id: "comissao", rotulo: "− Comissão do marketplace", valor: brl(plataforma), pct: pctDe(plataforma, l.preco), tipo: "menos" },
    {
      rotulo: "− Comissão do afiliado",
      valor: brl(l.afiliado),
      pct: pctDe(l.afiliado, l.preco),
      nota: l.afiliado > 0 || sit.origem ? [sit.origem && `Venda por ${sit.origem}`, sit.criadorCompleto && `criador ${sit.criadorCompleto}`].filter(Boolean).join(" · ") || undefined : undefined,
      tipo: "menos",
    },
    { rotulo: "− Frete pago por você", valor: brl(l.frete), pct: pctDe(l.frete, l.preco), tipo: "menos" },
    { rotulo: "= Repasse do marketplace", valor: brl(repasse), pct: pctDe(repasse, l.preco), nota: "O que o marketplace libera para você", tipo: "total" },
    { rotulo: "− Impostos", valor: brl(l.impostos), pct: pctDe(l.impostos, l.preco), nota: "Pelo regime do CNPJ ligado ao anúncio", tipo: "menos" },
    {
      rotulo: "− Custo dos produtos",
      valor: l.custo > 0 ? brl(l.custo) : "sem custo",
      pct: l.custo > 0 ? pctDe(l.custo, l.preco) : "—",
      nota: semCusto
        ? "Falta o custo de algum item: o lucro aparece maior que o real"
        : l.itens.length === 1 && l.itens[0].qtd > 1
        ? `${l.itens[0].qtd} × ${brl(l.custo / l.itens[0].qtd)}`
        : undefined,
      tipo: "menos",
    },
    { rotulo: "= Sobrou", valor: brl(l.sobra), pct: pctDe(l.sobra, l.preco), tipo: "final" },
  ];

  // Comissão em detalhe: soma das partes de cada item
  const partes = l.itens.map((i) => ({ i, ...partesDoItem(l.mp, i) }));
  const somaP = (k: "percentual" | "fixa" | "outras") => partes.reduce((t, x) => t + x[k], 0);
  const cPercentual = somaP("percentual");
  const cFixa = somaP("fixa");
  const cOutras = somaP("outras");
  const umItem = partes.length === 1 ? partes[0] : null;
  const mesmaFaixa = partes.every((x) => x.faixa && partes[0].faixa && x.faixa.ate === partes[0].faixa.ate);
  const extraTT = l.mp === "tiktok_shop" ? CANAL.tiktok_shop?.extraPct ?? 0 : 0;
  const tabelaPadrao = l.itens.reduce((t, i) => t + Math.max(0, i.comissaoPadrao), 0);
  const unidades = qtd;
  const detalhePercentual =
    l.mp === "mercado_livre"
      ? `${pctDe(cPercentual, l.preco)} sobre ${brl(l.preco)}: o percentual do tipo de anúncio e da categoria`
      : partes[0]?.tabelaPct != null && mesmaFaixa
      ? `${taxaTxt(partes[0].tabelaPct)}${extraTT ? ` + ${taxaTxt(extraTT)} do programa de frete grátis` : ""} sobre ${brl(l.preco)} · tabela para ${faixaTexto(partes[0].canal as Canal, partes[0].unit)}${
          tabelaPadrao - cPercentual > 0.01 ? ` · cobrado ${pctDe(cPercentual, l.preco)}, abaixo da tabela` : ""
        }`
      : `pela faixa de preço de cada item (veja Por item)`;
  const detalheFixa = umItem
    ? umItem.fixoUnit > 0
      ? `${brl(umItem.fixoUnit)} por unidade × ${umItem.i.qtd} · tabela para ${faixaTexto(umItem.canal as Canal, umItem.unit)}`
      : umItem.canal
      ? `não se aplica a ${faixaTexto(umItem.canal, umItem.unit)}`
      : "não informada"
    : `soma das ${unidades} unidades do pacote`;
  const afPct = umItem && umItem.i.afiliadoPct > 0 ? umItem.i.afiliadoPct : l.preco > 0 ? (l.afiliado / l.preco) * 100 : 0;
  const detalheAfiliado =
    l.afiliado > 0
      ? [`${pct(afPct)} da venda`, sit.origem, sit.criadorCompleto].filter(Boolean).join(" · ")
      : sit.origem
      ? `${sit.origem}: o marketplace não informou comissão de afiliado`
      : "sem afiliado nesta venda";
  const ex = extrato !== "carregando" && extrato.ok ? extrato.extrato : null;
  const gravado = extrato !== "carregando" && extrato.ok ? extrato.gravado : null;
  type LinhaComissao = { rotulo: string; detalhe: string; valor: number };
  const linhasComissao: LinhaComissao[] = [
    { rotulo: l.mp === "mercado_livre" ? "Tarifa de venda (percentual)" : "Comissão percentual", detalhe: detalhePercentual, valor: cPercentual },
    { rotulo: l.mp === "mercado_livre" ? "Custo fixo por unidade" : l.mp === "tiktok_shop" ? "Tarifa fixa por item" : "Taxa fixa por item", detalhe: detalheFixa, valor: cFixa },
    ...(l.mp === "mercado_livre" ? [] : [{ rotulo: "Outras taxas", detalhe: cOutras > 0.004 ? OUTRAS[l.mp] ?? "Demais taxas do marketplace" : "Nenhuma além da tabela", valor: cOutras }]),
    ...(l.mp === "mercado_livre" && !(l.afiliado > 0) ? [] : [{ rotulo: "Comissão do afiliado", detalhe: detalheAfiliado, valor: l.afiliado }]),
  ];

  async function copiar() {
    try {
      await navigator.clipboard.writeText(l.pedido);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sem permissão para copiar */
    }
  }

  const corSobra = l.sobra < 0 ? "text-red-700" : "text-emerald-700";
  const linkMl = l.mp === "mercado_livre" ? `https://www.mercadolivre.com.br/vendas/${l.pedidosML[0] || l.pedido}/detalhe` : "";

  // Nota fiscal (Mercado Livre e Shopee): seção depois da comissão em detalhe; a linha fechada já diz se a nota foi lida
  const secaoNota =
    l.mp === "mercado_livre" || l.mp === "shopee" ? (
      <section aria-labelledby="painel-nota" aria-busy={nota === "carregando"}>
        <h3 id="painel-nota">
          <button
            type="button"
            onClick={() => setVerNota((v) => !v)}
            aria-expanded={verNota}
            aria-controls="painel-nota-corpo"
            className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-50"
          >
            <span className="text-[13px] font-semibold text-slate-600">Nota fiscal</span>
            <span className="flex items-center gap-3 tabular-nums">
              {nota === "carregando" ? (
                <span className="text-xs text-slate-500">Lendo a nota…</span>
              ) : nf ? (
                <>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    {nf.numero ? `Lida, nº ${nf.numero}` : "Lida"}
                  </span>
                  <span className="text-sm font-semibold text-slate-900">{brl(nf.total)}</span>
                </>
              ) : (
                <span className="text-xs font-medium text-amber-700">{RESUMO_NOTA[nota.ok ? "erro" : nota.motivo]}</span>
              )}
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`text-slate-500 transition-transform motion-reduce:transition-none ${verNota ? "rotate-180" : ""}`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </button>
        </h3>
        {verNota && (
          <div id="painel-nota-corpo" className="pt-1">
            <div className="rounded-xl bg-slate-50 p-3 text-xs tabular-nums">
              {nota === "carregando" ? (
                <p className="text-slate-500">Buscando a nota {NO_MP[l.mp] ?? "no marketplace"}…</p>
              ) : !nota.ok ? (
                <p className="leading-relaxed text-slate-600">{nota.mensagem}</p>
              ) : (
                <>
                  <p className="text-slate-500">
                    NF-e {nota.nota.numero ? `nº ${nota.nota.numero}` : ""}
                    {nota.nota.serie ? `, série ${nota.nota.serie}` : ""}
                    {nota.nota.emitidaEm ? `, emitida em ${new Date(nota.nota.emitidaEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}.{" "}
                    {nota.nota.origem === "emissor_ml" ? "Emitida pelo emissor do Mercado Livre." : nota.nota.origem === "shopee" ? "Nota enviada para a Shopee." : "XML anexado na venda."}
                  </p>
                  {l.mp === "mercado_livre" && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={baixarPdf}
                        disabled={pdf.baixando}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 3v12" />
                          <path d="m7 10 5 5 5-5" />
                          <path d="M5 21h14" />
                        </svg>
                        {pdf.baixando ? "Baixando…" : "Baixar PDF da nota"}
                      </button>
                      {pdf.erro && (
                        <span role="alert" className="text-xs leading-snug text-amber-800">
                          {pdf.erro}
                        </span>
                      )}
                    </div>
                  )}
                  <dl className="mt-1.5">
                    {(
                      [
                        ["Produtos", nota.nota.produtos, false],
                        ["Frete cobrado do comprador", nota.nota.frete, false],
                        ["Outras despesas (acréscimos)", nota.nota.outras, false],
                        ["Seguro", nota.nota.seguro, false],
                        ["IPI", nota.nota.ipi, false],
                        ["ICMS de substituição tributária", nota.nota.st, false],
                        ["Desconto", nota.nota.desconto, true],
                      ] as [string, number, boolean][]
                    )
                      .filter(([rot, v]) => v > 0 || rot === "Produtos")
                      .map(([rot, v, menos]) => (
                        <div key={rot} className="flex items-baseline justify-between gap-3 py-1">
                          <dt className="text-slate-600">{rot}</dt>
                          <dd className="text-slate-800">
                            {menos ? "− " : ""}
                            {brl(v)}
                          </dd>
                        </div>
                      ))}
                    {nota.nota.resumida && Math.abs(nota.nota.total - nota.nota.produtos) > 0.004 && (
                      <div className="flex items-baseline justify-between gap-3 py-1">
                        <dt className="text-slate-600">{nota.nota.total > nota.nota.produtos ? "Frete e outros valores" : "Descontos"}</dt>
                        <dd className="text-slate-800">
                          {nota.nota.total > nota.nota.produtos ? "" : "− "}
                          {brl(Math.abs(nota.nota.total - nota.nota.produtos))}
                        </dd>
                      </div>
                    )}
                    <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-2 font-semibold text-slate-900">
                      <dt>Total da nota</dt>
                      <dd>{brl(nota.nota.total)}</dd>
                    </div>
                  </dl>
                  {nota.nota.resumida && (
                    <p className="mt-2 leading-snug text-slate-500">A Shopee informa só o número, a chave e os totais da nota. O frete, as despesas e os impostos não vêm separados, e o PDF fica no seu emissor de notas ou na Central do Vendedor da Shopee.</p>
                  )}
                  {nota.nota.impostos.length > 0 && (
                    <div className="mt-2 border-t border-slate-200 pt-2">
                      <p className="font-medium text-slate-700">Impostos destacados na nota</p>
                      <ul className="mt-1 space-y-1">
                        {nota.nota.impostos.map((x) => (
                          <li key={x.rotulo} className="flex justify-between gap-3">
                            <span className="text-slate-600">{x.rotulo}</span>
                            <span className="text-slate-800">{brl(x.valor)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {Math.abs(nota.nota.produtos - l.preco) > 0.05 && (
                    <p className="mt-2 leading-snug text-amber-800">
                      Os produtos na nota somam {brl(nota.nota.produtos)}, e a venda aqui é de {brl(l.preco)}.
                    </p>
                  )}
                  {nota.nota.outras > 0 && (
                    <p className="mt-2 leading-snug text-slate-600">
                      A nota tem {brl(nota.nota.outras)} de outras despesas. Elas entram na base do imposto da nota, mas ainda não estão no imposto calculado aqui.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>
    ) : null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="painel-pedido-titulo">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onFechar} aria-hidden="true" />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-[480px] flex-col bg-white shadow-2xl">
        <div className="space-y-3 border-b border-slate-100 px-6 pb-4 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <MarcaMP mp={l.mp} tamanho={28} />
              <p className="truncate text-sm text-slate-600">
                {nomeMp}
                {loja ? ` · loja ${loja}` : ""}
              </p>
            </div>
            <button ref={fechar} type="button" onClick={onFechar} aria-label="Fechar pedido" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="painel-pedido-titulo" className="break-all font-mono text-lg font-medium text-slate-900">
                {l.pedido}
              </h2>
              <button type="button" onClick={copiar} className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-slate-900">
                {copiado ? "Copiado" : "Copiar"}
              </button>
            </div>
            {cliente && (
              <p className="mt-1 text-sm text-slate-800">
                <span className="text-slate-500">Cliente: </span>
                {cliente}
              </p>
            )}
            <p className="mt-1 text-[13px] text-slate-500">
              {quando}
              {l.uf ? ` · entrega para ${l.uf}` : ""}
            </p>
            {l.envio !== undefined &&
              (l.envio ? (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
                  <EtiquetaEnvio envio={l.envio} detalhe={l.envioDetalhe} em={l.envioEm} completo />
                  {l.envioDetalhe && <span>{l.envioDetalhe}</span>}
                  {l.envioEm && (
                    <span className="text-xs text-slate-400">
                      lido em{" "}
                      {new Date(l.envioEm)
                        .toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
                        .replace(",", "")}
                    </span>
                  )}
                </p>
              ) : (
                <p className="mt-2 text-xs text-slate-500">Envio: o marketplace ainda não informou. Aparece depois de Reprocessar pedidos.</p>
              ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(sit.origem || sit.criador) && <EtiquetaAfiliado venda={l} className="text-[12px]" />}
            {l.pedidosML.length > 1 && (
              <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-600" title={l.pedidosML.join(", ")}>
                Pacote com {l.pedidosML.length} pedidos: {l.pedidosML.map((x) => `…${x.slice(-6)}`).join(", ")}
              </span>
            )}
            <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-600">
              {qtd} {qtd === 1 ? "unidade" : "unidades"}
              {l.itens.length > 1 ? ` · ${l.itens.length} produtos` : ""}
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <section className="space-y-2.5">
            <h3 className="text-[13px] font-semibold text-slate-600">Itens</h3>
            {retorno && (
              <p role={retorno.ok ? "status" : "alert"} className={`rounded-lg border px-3 py-2 text-sm ${retorno.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
                {retorno.texto}
              </p>
            )}
            {l.itens.map((i) => {
              const editando = edicao.id === i.id;
              const unit = numero(edicao.valor);
              return (
                <div key={i.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm leading-snug text-slate-800">
                        <b className={i.qtd > 1 ? "text-amber-700" : "text-slate-500"}>{i.qtd}×</b> {i.produto}
                      </p>
                      <p className="mt-1 font-mono text-[11.5px] text-slate-500">{i.sku || "sem SKU"}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-semibold text-slate-900">{brl(i.preco)}</p>
                      <p className={`mt-1 text-xs ${i.custo > 0 ? "text-slate-500" : "text-amber-700"}`}>
                        {i.custo > 0 ? `custo ${i.qtd > 1 ? `${i.qtd} × ${brl(i.custo / i.qtd)}` : brl(i.custo)}${i.manual ? " · manual" : ""}` : "sem custo"}
                      </p>
                      {l.itens.length > 1 && i.custo > 0 && (
                        <p className={`mt-0.5 text-xs ${i.sobra < 0 ? "text-red-700" : "text-slate-500"}`}>
                          sobrou {brl(i.sobra)} · {pct(i.margem)}
                        </p>
                      )}
                    </div>
                  </div>
                  {editando ? (
                    <div
                      className="mt-3 space-y-2 border-t border-slate-100 pt-3"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !edicao.salvando) onSalvar(i);
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          onCancelar();
                        }
                      }}
                    >
                      <label className="block text-xs font-medium text-slate-600">
                        Custo de 1 peça
                        <input autoFocus className="input mt-1 text-right" inputMode="decimal" placeholder="0,00" value={edicao.valor} onChange={(e) => onValor(e.target.value)} />
                      </label>
                      {i.qtd > 1 && (
                        <p className="text-right text-xs text-slate-500">
                          {unit > 0 ? (
                            <>
                              {i.qtd} × {brl(unit)} = <b className="text-slate-800">{brl(unit * i.qtd)}</b>
                            </>
                          ) : (
                            <>será multiplicado por {i.qtd}</>
                          )}
                        </p>
                      )}
                      <label className="block text-xs font-medium text-slate-600">
                        Senha master
                        <input type="password" className="input mt-1" autoComplete="off" value={edicao.senha} onChange={(e) => onSenha(e.target.value)} />
                      </label>
                      <div className="flex gap-2">
                        <button type="button" className="btn flex-1" onClick={() => onSalvar(i)} disabled={edicao.salvando}>
                          {edicao.salvando ? "Salvando…" : "Salvar custo"}
                        </button>
                        <button type="button" className="btn-ghost" onClick={onCancelar}>
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 text-right">
                      <button type="button" onClick={() => onEditar(i)} className={`text-xs font-medium underline underline-offset-4 ${i.custo > 0 ? "text-slate-600 hover:text-slate-900" : "text-amber-700"}`}>
                        {i.custo > 0 ? "Editar custo" : "Informar custo"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section>
            <h3 className="mb-1.5 text-[13px] font-semibold text-slate-600">Para onde foi a venda</h3>
            {conta.map((c, k) => (
              <div key={c.rotulo} className={`py-2.5 ${k === 0 ? "" : c.tipo === "total" || c.tipo === "final" ? "border-t border-slate-300" : "border-t border-slate-100"}`}>
                {c.id === "comissao" && padrao ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setVerPadrao((v) => !v)}
                      aria-expanded={verPadrao}
                      aria-controls="painel-regra-padrao"
                      className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-0.5 text-left tabular-nums hover:bg-slate-50"
                    >
                      <span className="text-sm text-slate-700">{c.rotulo}</span>
                      <span className="flex items-center gap-3 whitespace-nowrap">
                        <span className="text-xs text-slate-500">{c.pct}</span>
                        <span className="min-w-[96px] text-right text-sm text-slate-800">{c.valor}</span>
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className={`-mr-1 text-slate-500 transition-transform motion-reduce:transition-none ${verPadrao ? "rotate-180" : ""}`}
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                    </button>
                    {verPadrao && canalPadrao && (
                      <div id="painel-regra-padrao" className="mt-2 rounded-xl bg-slate-50 p-3 text-xs tabular-nums">
                        <p className="mb-1.5 font-medium text-slate-700">Pela regra padrão {DO_MP[l.mp] ?? "do marketplace"}</p>
                        <div className="flex items-baseline justify-between gap-3 py-1">
                          <span className="min-w-0 text-slate-600">
                            {faixaUm
                              ? `Comissão de ${taxaTxt(faixaUm.comissao)}${canalPadrao.extraPct ? ` + ${taxaTxt(canalPadrao.extraPct)} do programa de frete grátis` : ""} sobre ${brl(l.preco)}`
                              : "Comissão de cada item pela sua faixa de preço"}
                          </span>
                          <span className="shrink-0 text-slate-800">{brl(padrao.percentual)}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 py-1">
                          <span className="min-w-0 text-slate-600">
                            {um && faixaUm
                              ? (faixaUm.fixa === "metade" ? unitUm / 2 : faixaUm.fixa) > 0
                                ? `${l.mp === "mercado_livre" ? "Custo fixo" : l.mp === "tiktok_shop" ? "Tarifa por item vendido" : "Taxa fixa"} de ${brl(faixaUm.fixa === "metade" ? unitUm / 2 : faixaUm.fixa)} × ${um.qtd} (${faixaTexto(canalPadrao, unitUm)})`
                                : `Sem taxa fixa para ${faixaTexto(canalPadrao, unitUm)}`
                              : "Taxa fixa de cada item pela sua faixa de preço"}
                          </span>
                          <span className="shrink-0 text-slate-800">{brl(padrao.fixa)}</span>
                        </div>
                        <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-2 font-semibold text-slate-900">
                          <span>Total pela regra padrão</span>
                          <span className="flex items-baseline gap-3 whitespace-nowrap">
                            <span className="font-normal text-slate-500">{pctDe(totalPadrao, l.preco)}</span>
                            <span>{brl(totalPadrao)}</span>
                          </span>
                        </div>
                        <p className={`mt-2 leading-snug ${Math.abs(difPadrao) < 0.01 ? "text-slate-600" : difPadrao < 0 ? "text-emerald-800" : "text-amber-800"}`}>
                          {Math.abs(difPadrao) < 0.01
                            ? `Cobrado ${brl(plataforma)}: igual à regra padrão.`
                            : difPadrao < 0
                            ? `Cobrado ${brl(plataforma)}: ${brl(-difPadrao)} a menos que a regra padrão${l.mp === "mercado_livre" ? " (o percentual da categoria é menor)" : l.mp === "tiktok_shop" ? " (incentivo de vendedor novo com comissão zero, campanha ou desconto na tarifa)" : " (rebate, campanha ou desconto na tarifa)"}.`
                            : `Cobrado ${brl(plataforma)}: ${brl(difPadrao)} a mais que a regra padrão${l.mp === "mercado_livre" ? " (anúncio Premium ou categoria com percentual maior)" : " (outras taxas do pedido, como serviço ou transação)"}.`}
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                <>
                <div className="flex items-baseline justify-between gap-3 tabular-nums">
                  <span className={c.tipo === "final" ? `text-lg font-bold ${corSobra}` : c.tipo === "menos" ? "text-sm text-slate-700" : "text-sm font-semibold text-slate-900"}>{c.rotulo}</span>
                  <span className="flex items-baseline gap-3 whitespace-nowrap">
                    <span className="text-xs text-slate-500">{c.pct}</span>
                    <span className={`min-w-[96px] text-right ${c.tipo === "final" ? `text-lg font-bold ${corSobra}` : c.tipo === "menos" ? "text-sm text-slate-800" : "text-sm font-semibold text-slate-900"}`}>{c.valor}</span>
                  </span>
                </div>
                {c.nota && <p className="mt-0.5 text-xs text-slate-500">{c.nota}</p>}
                </>
                )}
              </div>
            ))}
          </section>

          <section aria-labelledby="painel-comissao" aria-busy={verComissao && extrato === "carregando"}>
            <h3 id="painel-comissao">
              <button
                type="button"
                onClick={() => setVerComissao((v) => !v)}
                aria-expanded={verComissao}
                aria-controls="painel-comissao-corpo"
                className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-50"
              >
                <span className="text-[13px] font-semibold text-slate-600">Comissão em detalhe</span>
                <span className="flex items-center gap-3 tabular-nums">
                  <span className="text-xs text-slate-500">{pctDe(ex ? ex.total : l.comissao, l.preco)}</span>
                  <span className="text-sm font-semibold text-slate-900">{brl(ex ? ex.total : l.comissao)}</span>
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={`text-slate-500 transition-transform motion-reduce:transition-none ${verComissao ? "rotate-180" : ""}`}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </button>
            </h3>
            {verComissao && (
            <div id="painel-comissao-corpo" className="pt-1">
            <div className="mb-1.5 flex flex-wrap items-baseline justify-end gap-2">
              {ex ? (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ex.situacao === "real" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                  {ex.situacao === "real" ? `Valores reais ${DO_MP[l.mp] ?? "do marketplace"}` : "Estimado pela TikTok"}
                </span>
              ) : extrato !== "carregando" ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">Pela tabela de taxas</span>
              ) : null}
            </div>
            {extrato === "carregando" && (
              <p role="status" className="mb-1 text-xs text-slate-500">
                Buscando o extrato do pedido {NO_MP[l.mp] ?? "no marketplace"}… Enquanto isso, a divisão pela tabela de taxas.
              </p>
            )}
            {extrato !== "carregando" && !extrato.ok && (
              <p className="mb-1 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-900">
                {extrato.mensagem} Abaixo, a divisão pela tabela de taxas.
              </p>
            )}
            {(ex ? ex.linhas : linhasComissao).map((c, k) => {
              const partes = "sub" in c ? c.sub : undefined;
              return (
                <div key={`${c.rotulo}-${k}`} className={`py-2.5 ${k === 0 ? "" : "border-t border-slate-100"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-800">{c.rotulo}</p>
                      {c.detalhe && <p className="mt-0.5 text-xs leading-snug text-slate-500">{c.detalhe}</p>}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm text-slate-900">{brl(c.valor)}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{pctDe(c.valor, l.preco)}</p>
                    </div>
                  </div>
                  {partes && partes.length > 0 && (
                    <ul className="mt-2 space-y-1.5 border-l-2 border-slate-100 pl-3">
                      {partes.map((s, j) => (
                        <li key={`${s.rotulo}-${j}`} className="flex items-baseline justify-between gap-3 text-xs">
                          <span className="min-w-0 text-slate-600">
                            {s.rotulo}
                            {s.detalhe && <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">{s.detalhe}</span>}
                          </span>
                          <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
                            {s.conta ? <span className="text-slate-500">{s.conta}</span> : <span className="text-slate-400">{pctDe(s.valor, l.preco)}</span>}
                            <span className="min-w-[72px] text-right text-slate-700">
                              {s.menos ? "− " : ""}
                              {brl(s.valor)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
            <div className="flex items-baseline justify-between gap-3 border-t border-slate-300 py-2.5 tabular-nums">
              <span className="text-sm font-semibold text-slate-900">{ex ? "Total cobrado no extrato" : "Total descontado da venda"}</span>
              <span className="flex items-baseline gap-3 whitespace-nowrap">
                <span className="text-xs text-slate-500">{pctDe(ex ? ex.total : l.comissao, l.preco)}</span>
                <span className="min-w-[96px] text-right text-sm font-semibold text-slate-900">{brl(ex ? ex.total : l.comissao)}</span>
              </span>
            </div>
            {ex && gravado != null && Math.abs(ex.total - gravado) > 0.05 && (
              <p className="mb-1 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-snug text-slate-600">
                Na venda está gravado {brl(gravado)} de comissão: é o valor usado na conta do lucro. Ele é atualizado quando os pedidos são sincronizados de novo.
              </p>
            )}
            {ex && (ex.resumo.frete != null || ex.resumo.repasse != null) && (
              <div className="mt-1 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs tabular-nums">
                {ex.resumo.frete != null && (
                  <div>
                    <p className="text-slate-500">Frete no extrato</p>
                    <p className="mt-0.5 text-sm text-slate-900">{brl(ex.resumo.frete)}</p>
                  </div>
                )}
                {ex.resumo.repasse != null && (
                  <div>
                    <p className="text-slate-500">{l.mp === "shopee" ? "Renda do pedido" : ex.situacao === "real" ? "Você recebe (extrato)" : "Você deve receber"}</p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900">{brl(ex.resumo.repasse)}</p>
                  </div>
                )}
              </div>
            )}
            {ex && ex.conferencia && (
              <p className={`mt-2 rounded-lg px-3 py-2 text-xs leading-snug ${Math.abs(ex.conferencia.diferenca) <= 0.05 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
                {Math.abs(ex.conferencia.diferenca) <= 0.05
                  ? `Confere: venda − taxas − frete = ${brl(ex.conferencia.recebe)}, igual à ${ex.conferencia.rotulo} ${DO_MP[l.mp] ?? ""}.`
                  : `A conta (venda − taxas − frete) fica ${brl(Math.abs(ex.conferencia.diferenca))} ${ex.conferencia.diferenca > 0 ? "abaixo" : "acima"} da ${ex.conferencia.rotulo} ${DO_MP[l.mp] ?? ""} (${brl(ex.conferencia.recebe)}). Pode ser reembolso, frete de devolução ou outro ajuste do pedido.`}
              </p>
            )}
            {ex && ex.extras.length > 0 && (
              <div className="mt-2 rounded-xl border border-slate-200 p-3">
                <p className="mb-1 text-xs font-medium text-slate-600">Outros valores no extrato (fora da soma acima)</p>
                {ex.extras.map((c, k) => (
                  <div key={`${c.rotulo}-${k}`} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                    <span className="min-w-0 text-slate-600">
                      {c.rotulo}
                      {c.detalhe ? <span className="text-slate-400"> · {c.detalhe}</span> : null}
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-700">{brl(c.valor)}</span>
                  </div>
                ))}
              </div>
            )}
            {!ex && l.itens.length > 1 && (
              <div className="mt-1 rounded-xl bg-slate-50 p-3">
                <p className="mb-1.5 text-xs font-medium text-slate-600">Por item</p>
                {partes.map((x) => (
                  <div key={x.i.id} className="flex items-baseline justify-between gap-3 py-1 text-xs">
                    <span className="min-w-0 truncate text-slate-700" title={x.i.produto}>
                      {x.i.qtd}× {x.i.produto}
                    </span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-slate-600">
                      {brl(x.i.comissao)} de {brl(x.i.preco)} · {pctDe(x.i.comissao, x.i.preco)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs leading-relaxed text-slate-500">{ex ? ex.fonte : FONTE[l.mp] ?? "Valores informados pelo marketplace no pedido."}</p>
            </div>
            )}
          </section>

          {secaoNota}

          <section className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Margem de contribuição</p>
              <p className={`mt-1 text-lg font-semibold tabular-nums ${l.sobra < 0 ? "text-red-700" : "text-slate-900"}`}>{pct(l.margem)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs text-slate-500">ROI sobre o custo</p>
              <p className={`mt-1 text-lg font-semibold tabular-nums ${l.roi != null && l.roi < 0 ? "text-red-700" : "text-slate-900"}`}>{l.roi == null ? "—" : pct(l.roi)}</p>
              {l.roi == null && <p className="text-xs text-amber-700">falta o custo</p>}
            </div>
          </section>
          <p className="text-xs leading-relaxed text-slate-500">
            Frete pago pelo comprador: {brl(l.freteComprador)}.{" "}
            {l.mp === "mercado_livre" && freteNaNotaML(l.data)
              ? "Ele não fica com você, mas vai na nota fiscal: entra no cálculo do imposto."
              : l.mp === "mercado_livre"
                ? "Só informativo: no Mercado Livre ele entra no cálculo do imposto nas vendas a partir de 1º/01/2027."
                : "Só informativo, não entra no lucro."}
          </p>
        </div>

        <div className="flex gap-2 border-t border-slate-100 px-6 py-3.5">
          <button type="button" onClick={copiar} className="btn-ghost flex-1">
            {copiado ? "Número copiado" : "Copiar nº do pedido"}
          </button>
          {linkMl ? (
            <a href={linkMl} target="_blank" rel="noopener noreferrer" className="btn flex-1 text-center">
              Abrir no Mercado Livre
            </a>
          ) : (
            <button type="button" onClick={onFechar} className="btn flex-1">
              Fechar
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
