"use client";

import MarcaMP from "@/components/MarcaMP";
import { brl, pct } from "@/lib/types";
import type { TotalMarketplace } from "@/lib/pedidos-filtros";

// Faixa discreta com o faturamento, o lucro e a margem (% do faturamento que virou lucro) de cada marketplace.
// Clicar filtra a tela só por ele; clicar de novo (ou em "Ver todos") volta a mostrar tudo.
export default function FaixaMarketplaces({ itens, selecionado, onEscolher }: { itens: TotalMarketplace[]; selecionado: string | null; onEscolher: (id: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar os pedidos por marketplace">
      {itens.map((m) => {
        const ativo = selecionado === m.id;
        const vazio = m.pedidos === 0;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onEscolher(m.id)}
            aria-pressed={ativo}
            title={ativo ? `Mostrando só ${m.nome}. Clique para ver todos de novo.` : `Ver só os pedidos: ${m.nome}`}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${ativo ? "border-brand bg-brand-light" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"} ${vazio && !ativo ? "opacity-60" : ""}`}
          >
            <MarcaMP mp={m.id} tamanho={20} />
            <span className="leading-tight">
              <span className="block text-[11px] font-semibold text-slate-500">
                {m.nome}
                <span className="font-normal text-slate-400"> · {m.pedidos} {m.pedidos === 1 ? "pedido" : "pedidos"}</span>
              </span>
              <span className="block text-xs tabular-nums text-slate-500">
                Faturamento <b className="text-sm font-semibold text-slate-800">{brl(m.faturamento)}</b>
                <span className="mx-1.5 text-slate-300">|</span>
                Lucro <b className={`text-sm font-semibold ${vazio ? "text-slate-400" : m.lucro < 0 ? "text-red-700" : "text-emerald-700"}`}>{brl(m.lucro)}</b>
                <span
                  title="Margem: de cada R$ 100 vendidos, quanto virou lucro (lucro ÷ faturamento)"
                  className={`ml-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${m.margem == null ? "bg-slate-100 text-slate-400" : m.margem < 0 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}
                >
                  {m.margem == null ? "—" : pct(m.margem)}
                </span>
              </span>
            </span>
          </button>
        );
      })}
      {selecionado && (
        <button type="button" onClick={() => onEscolher(selecionado)} className="text-xs text-slate-500 underline hover:text-slate-700">
          Ver todos
        </button>
      )}
    </div>
  );
}
