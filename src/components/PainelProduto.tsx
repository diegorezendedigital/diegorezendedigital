"use client";

// Painel lateral do produto do armazém: cadastro, custo e histórico, kit, peso e envio no Mercado Livre,
// vendas dos últimos 30 dias por canal, preços e margens salvos e os anúncios ligados.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { brl, campo, formatarCnpj } from "@/lib/types";
import type { Company, CustoProduto, Product } from "@/lib/types";
import { custoEnvioMl, medidasDoProduto, pesoCubicoKg } from "@/lib/frete-ml";
import { chaveSku } from "@/lib/sku";

export type PecaPainel = { id: string; nome: string; sku: string; qtd: number; custo: number };
export type AnuncioPainel = {
  id: string;
  canal: string;
  canalCls: string;
  conta: string;
  titulo: string;
  preco: number;
  status: string | null;
  link: string | null;
  foto: string | null;
  lucro: number | null;
  margem: number | null;
};

type Venda = { id: string; marketplace_id: string | null; quantity: number; sale_price: number; profit: number; sold_at: string; sku: string | null; product_id: string | null };

const NOME_CANAL: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" };
const TIPO: Record<string, string> = { unico: "Único", multi: "Único", kit: "KIT" };
const DIAS = 30;

const data = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const kg = (v: number) => `${campo(Math.round(v * 1000) / 1000)} kg`;
const pct = (v: number) => `${campo(Math.round(v * 10) / 10)}%`;

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="text-slate-500">{rotulo}</dt>
      <dd className="min-w-0 text-right text-slate-900">{children}</dd>
    </div>
  );
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-slate-100 pt-4">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{titulo}</h3>
      {children}
    </section>
  );
}

export default function PainelProduto({
  produto: p,
  empresa,
  pecas,
  anuncios,
  onFechar,
  onAbrirFamilia,
}: {
  produto: Product;
  empresa: Company | null;
  pecas: PecaPainel[] | null;
  anuncios: AnuncioPainel[];
  onFechar: () => void;
  onAbrirFamilia?: (nome: string) => void;
}) {
  const fechar = useRef<HTMLButtonElement>(null);
  const aoFechar = useRef(onFechar);
  aoFechar.current = onFechar;
  const [historico, setHistorico] = useState<CustoProduto[] | null>(null);
  const [vendas, setVendas] = useState<Venda[] | null>(null);
  const [erroVendas, setErroVendas] = useState("");

  // Só ao abrir: foco no X e Esc fecha
  useEffect(() => {
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") aoFechar.current();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  useEffect(() => {
    let vivo = true;
    setHistorico(null);
    setVendas(null);
    setErroVendas("");
    supabase
      .from("product_costs")
      .select("*")
      .eq("product_id", p.id)
      .order("valid_from", { ascending: false })
      .limit(6)
      .then((r: { data: unknown }) => vivo && setHistorico((r.data ?? []) as CustoProduto[]));
    // Vendas do produto: pelo vínculo ou pelo SKU (sem diferenciar maiúsculas, espaço, hífen e acento, como nos pedidos)
    (async () => {
      const desde = new Date(Date.now() - DIAS * 864e5).toISOString();
      const campos = "id, marketplace_id, quantity, sale_price, profit, sold_at, sku, product_id";
      const consultas = [supabase.from("sales").select(campos).eq("store_id", p.store_id).eq("product_id", p.id).gte("sold_at", desde).limit(5000)];
      const partes = String(p.sku ?? "")
        .split(/[\s_-]+/)
        .filter(Boolean)
        .map((x) => x.replace(/[\\%]/g, (c) => `\\${c}`));
      if (partes.length) consultas.push(supabase.from("sales").select(campos).eq("store_id", p.store_id).ilike("sku", partes.join("%")).gte("sold_at", desde).limit(5000));
      const rs = await Promise.all(consultas);
      if (!vivo) return;
      const falha = rs.find((r) => r.error);
      if (falha?.error) {
        setErroVendas("Não foi possível carregar as vendas deste produto. Tente abrir de novo.");
        setVendas([]);
        return;
      }
      const chave = chaveSku(p.sku);
      const juntas = new Map<string, Venda>();
      rs.forEach((r) =>
        ((r.data ?? []) as Venda[]).forEach((v) => {
          if (v.product_id === p.id || (chave && chaveSku(v.sku) === chave)) juntas.set(v.id, v);
        }),
      );
      setVendas(Array.from(juntas.values()));
    })();
    return () => {
      vivo = false;
    };
  }, [p.id, p.sku, p.store_id]);

  const custo = Number(p.cost_price) || 0;
  const creditos = (Number(p.icms_credit) || 0) + (Number(p.pis_credit) || 0) + (Number(p.cofins_credit) || 0);
  const med = medidasDoProduto(p);
  const cubico = pesoCubicoKg(med);
  const pesoConta = med.pesoKg > 0 ? Math.max(med.pesoKg, cubico) : 0;
  const precoMl = Number(p.ml_preco) || 0;
  const envio = precoMl > 0 && pesoConta > 0 ? custoEnvioMl(precoMl, pesoConta) : null;

  // Vendas por canal
  const porCanal = new Map<string, { un: number; fat: number; lucro: number }>();
  (vendas ?? []).forEach((v) => {
    const c = v.marketplace_id || "outro";
    const t = porCanal.get(c) ?? { un: 0, fat: 0, lucro: 0 };
    t.un += Math.max(Number(v.quantity) || 1, 1);
    t.fat += Number(v.sale_price) || 0;
    t.lucro += Number(v.profit) || 0;
    porCanal.set(c, t);
  });
  const total = Array.from(porCanal.values()).reduce((a, t) => ({ un: a.un + t.un, fat: a.fat + t.fat, lucro: a.lucro + t.lucro }), { un: 0, fat: 0, lucro: 0 });
  const ultima = (vendas ?? []).reduce<string | null>((m, v) => (!m || v.sold_at > m ? v.sold_at : m), null);

  const canais: { nome: string; preco: number | null | undefined; margem: number | null | undefined; extra?: string }[] = [
    {
      nome: "Mercado Livre",
      preco: p.ml_preco,
      margem: p.promo_min_margin,
      extra: p.promo_auto ? "promoção automática ligada" : undefined,
    },
    { nome: "Shopee", preco: p.shopee_preco, margem: p.shopee_margem },
    { nome: "TikTok Shop", preco: p.tiktok_preco, margem: p.tiktok_margem },
  ];

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="painel-produto-titulo">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onFechar} aria-hidden="true" />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-[480px] flex-col bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 pb-4 pt-5">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            {p.imagem_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.imagem_url} alt="" className="h-full w-full object-cover" />
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="painel-produto-titulo" className="line-clamp-2 text-base font-semibold leading-snug text-slate-900">
              {p.name}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-mono">{p.sku || "sem SKU"}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">{TIPO[p.tipo ?? "unico"]}</span>
              {p.grupo &&
                (onAbrirFamilia ? (
                  <button
                    type="button"
                    onClick={() => onAbrirFamilia(p.grupo as string)}
                    className="rounded bg-brand-light px-1.5 py-0.5 font-semibold text-brand hover:underline"
                    title="Abrir a família"
                  >
                    família {p.grupo}
                  </button>
                ) : (
                  <span className="rounded bg-brand-light px-1.5 py-0.5 font-semibold text-brand">família {p.grupo}</span>
                ))}
            </p>
          </div>
          <button
            ref={fechar}
            type="button"
            onClick={onFechar}
            aria-label="Fechar produto"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          <section className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Custo un.</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{custo > 0 ? brl(custo) : "sem custo"}</p>
              {p.cost_updated_at && <p className="text-[11px] text-slate-500">desde {data(p.cost_updated_at)}</p>}
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Estoque</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{campo(Number(p.stock_qty) || 0)} un.</p>
              {custo > 0 && Number(p.stock_qty) > 0 && <p className="text-[11px] text-slate-500">{brl(custo * Number(p.stock_qty))} em estoque</p>}
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Vendidos em {DIAS} dias</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{vendas ? `${campo(total.un)} un.` : "…"}</p>
              {vendas && total.fat > 0 && <p className="text-[11px] text-slate-500">{brl(total.fat)} em vendas</p>}
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Sobra em {DIAS} dias</p>
              <p className={`mt-0.5 text-lg font-semibold tabular-nums ${total.lucro < 0 ? "text-red-600" : "text-slate-900"}`}>{vendas ? brl(total.lucro) : "…"}</p>
              {vendas && total.fat > 0 && <p className="text-[11px] text-slate-500">margem de {pct((total.lucro / total.fat) * 100)}</p>}
            </div>
          </section>

          <Secao titulo={`Vendas nos últimos ${DIAS} dias`}>
            {vendas === null ? (
              <p className="text-sm text-slate-500">Carregando…</p>
            ) : erroVendas ? (
              <p className="text-sm text-red-600">{erroVendas}</p>
            ) : vendas.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhuma venda deste produto nos últimos {DIAS} dias.</p>
            ) : (
              <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500">
                      <th className="pb-1 font-medium">Canal</th>
                      <th className="pb-1 text-right font-medium">Un.</th>
                      <th className="pb-1 text-right font-medium">Vendas</th>
                      <th className="pb-1 text-right font-medium">Sobra</th>
                      <th className="pb-1 text-right font-medium">Margem</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {Array.from(porCanal.entries())
                      .sort((a, b) => b[1].fat - a[1].fat)
                      .map(([c, t]) => (
                        <tr key={c} className="border-t border-slate-100">
                          <td className="py-1.5 text-slate-800">{NOME_CANAL[c] ?? c}</td>
                          <td className="py-1.5 text-right">{campo(t.un)}</td>
                          <td className="py-1.5 text-right">{brl(t.fat)}</td>
                          <td className={`py-1.5 text-right ${t.lucro < 0 ? "text-red-600" : ""}`}>{brl(t.lucro)}</td>
                          <td className="py-1.5 text-right">{t.fat > 0 ? pct((t.lucro / t.fat) * 100) : "—"}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-slate-500">
                  Preço médio de {brl(total.un > 0 ? total.fat / total.un : 0)} por unidade. Última venda em {data(ultima)}.
                </p>
              </>
            )}
          </Secao>

          <Secao titulo="Preços e margens salvos">
            <dl>
              {canais.map((c) => (
                <Linha key={c.nome} rotulo={c.nome}>
                  {c.margem == null && !(Number(c.preco) > 0) ? (
                    <span className="text-slate-400">não calculado</span>
                  ) : (
                    <>
                      {Number(c.preco) > 0 ? `vende a ${brl(Number(c.preco))}` : ""}
                      {c.margem != null ? `${Number(c.preco) > 0 ? ", " : ""}margem ${campo(Number(c.margem))}%` : ""}
                      {c.extra && <span className="block text-[11px] text-slate-500">{c.extra}</span>}
                    </>
                  )}
                </Linha>
              ))}
            </dl>
          </Secao>

          {pecas && (
            <Secao titulo="Composição do kit">
              {pecas.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma peça cadastrada neste kit.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {pecas.map((x) => (
                    <li key={x.id} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-slate-800">
                        {x.qtd} × {x.nome}
                        <span className="block font-mono text-[11px] text-slate-400">{x.sku}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-slate-900">{brl(x.custo * x.qtd)}</span>
                    </li>
                  ))}
                  <li className="flex justify-between border-t border-slate-100 pt-1.5 font-medium">
                    <span>Custo do kit</span>
                    <span className="tabular-nums">{brl(pecas.reduce((t, x) => t + x.custo * x.qtd, 0))}</span>
                  </li>
                </ul>
              )}
            </Secao>
          )}

          <Secao titulo="Custo">
            <dl>
              <Linha rotulo="Custo atual">{custo > 0 ? brl(custo) : "—"}</Linha>
              {creditos > 0 && (
                <Linha rotulo="Créditos por unidade">
                  {brl(creditos)}
                  <span className="block text-[11px] text-slate-500">
                    ICMS {brl(Number(p.icms_credit) || 0)}, PIS {brl(Number(p.pis_credit) || 0)}, COFINS {brl(Number(p.cofins_credit) || 0)}
                  </span>
                </Linha>
              )}
            </dl>
            <p className="mb-1 mt-2 text-xs font-medium text-slate-500">Histórico de custo</p>
            {historico === null ? (
              <p className="text-sm text-slate-500">Carregando…</p>
            ) : historico.length === 0 ? (
              <p className="text-sm text-slate-500">Sem mudanças de custo registradas.</p>
            ) : (
              <ul className="space-y-1 text-sm tabular-nums">
                {historico.map((h) => (
                  <li key={h.id} className="flex justify-between">
                    <span className="text-slate-500">a partir de {data(h.valid_from)}</span>
                    <span className="text-slate-900">{brl(Number(h.cost_price) || 0)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Secao>

          <Secao titulo="Peso e envio no Mercado Livre">
            <dl>
              <Linha rotulo="Peso">{med.pesoKg > 0 ? kg(med.pesoKg) : "—"}</Linha>
              <Linha rotulo="Medidas">
                {med.comprimentoCm > 0 && med.larguraCm > 0 && med.alturaCm > 0
                  ? `${campo(med.comprimentoCm)} × ${campo(med.larguraCm)} × ${campo(med.alturaCm)} cm`
                  : "—"}
              </Linha>
              {cubico > 0 && <Linha rotulo="Peso cúbico (C × L × A ÷ 6.000)">{kg(cubico)}</Linha>}
              {pesoConta > 0 && (
                <Linha rotulo="O Mercado Livre considera">
                  {kg(pesoConta)}
                  <span className="block text-[11px] text-slate-500">o peso {cubico > med.pesoKg ? "cúbico" : "real"}, que é o maior</span>
                </Linha>
              )}
              <Linha rotulo="Custo de envio">
                {envio ? (
                  <>
                    {brl(envio.valor)}
                    <span className="block text-[11px] text-slate-500">
                      no preço salvo de {brl(precoMl)} (peso {envio.faixaPeso}, {envio.faixaPreco})
                    </span>
                  </>
                ) : (
                  <span className="text-slate-400">{pesoConta > 0 ? "salve um preço na calculadora do Mercado Livre" : "informe o peso"}</span>
                )}
              </Linha>
            </dl>
          </Secao>

          <Secao titulo="Cadastro">
            <dl>
              <Linha rotulo="EAN">{p.ean || "—"}</Linha>
              <Linha rotulo="NCM">{p.ncm || "—"}</Linha>
              <Linha rotulo="CNPJ de compra">
                {empresa ? (
                  <>
                    {empresa.name}
                    {empresa.cnpj && <span className="block text-[11px] text-slate-500">{formatarCnpj(empresa.cnpj)}</span>}
                  </>
                ) : (
                  "—"
                )}
              </Linha>
              <Linha rotulo="Cadastrado em">{data(p.created_at)}</Linha>
            </dl>
          </Secao>

          <Secao titulo={`Anúncios ligados (${anuncios.length})`}>
            {anuncios.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum anúncio ligado a este produto.</p>
            ) : (
              <ul className="space-y-3">
                {anuncios.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    {a.foto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.foto} alt="" className="h-12 w-12 shrink-0 rounded border border-slate-200 object-cover" />
                    ) : (
                      <span className="h-12 w-12 shrink-0 rounded border border-slate-200 bg-slate-50" />
                    )}
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="flex items-center gap-1.5 text-xs">
                        <span className={`inline-flex h-4 items-center rounded-full px-1.5 text-[9px] font-bold ${a.canalCls}`}>{a.canal}</span>
                        <span className="truncate font-medium text-slate-700">{a.conta}</span>
                        {a.status && <span className="text-slate-400">{a.status}</span>}
                      </p>
                      <p className="mt-0.5 line-clamp-2 leading-snug text-slate-800">{a.titulo}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-600">
                        {brl(a.preco)}
                        {a.lucro != null && (
                          <span className={a.lucro < 0 ? "text-red-600" : "text-emerald-700"}>
                            {" "}
                            · sobra estimada {brl(a.lucro)}
                            {a.margem != null ? ` (${pct(a.margem)})` : ""}
                          </span>
                        )}
                        {a.link && (
                          <a href={a.link} target="_blank" rel="noopener noreferrer" className="ml-2 text-brand hover:underline">
                            Abrir
                          </a>
                        )}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Secao>
        </div>

        <div className="border-t border-slate-100 px-6 py-3">
          <button type="button" onClick={onFechar} className="btn w-full">
            Fechar
          </button>
        </div>
      </aside>
    </div>
  );
}
