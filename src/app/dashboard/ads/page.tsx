"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/types";
import LogoMarketplace from "@/components/LogoMarketplace";
import AdsCanal from "@/components/AdsCanal";
import ConexoesAds from "@/components/ConexoesAds";
import AdsTikTokPage from "../ads-tiktok/page";

// ADS dos três marketplaces: gasto de hoje e do mês e as métricas de cada um, só leitura.
type Conta = { id: string; nome: string };
type Aba = "ml" | "shopee" | "tiktok";
const ABAS: { id: Aba; nome: string }[] = [
  { id: "ml", nome: "Mercado Livre" },
  { id: "shopee", nome: "Shopee" },
  { id: "tiktok", nome: "TikTok Shop" },
];

export default function AdsPage() {
  const [aba, setAba] = useState<Aba>("ml");
  const [contas, setContas] = useState<{ ml: Conta[]; shopee: Conta[] } | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    apiFetch<{ ml: Conta[]; shopee: Conta[] }>("/api/ads/contas")
      .then(setContas)
      .catch((e) => setErro(mensagemErro(e)));
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">ADS</h1>
        <p className="text-sm text-slate-600">Gasto de hoje, do mês e as métricas dos anúncios pagos em cada marketplace.</p>
      </div>

      <ConexoesAds />

      <div className="flex flex-wrap gap-2" role="tablist">
        {ABAS.map((a) => (
          <button
            key={a.id}
            role="tab"
            aria-selected={aba === a.id}
            type="button"
            onClick={() => setAba(a.id)}
            className={"flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-medium " + (aba === a.id ? "border-ink bg-white shadow-sm" : "border-slate-300 bg-white/60 text-slate-600 hover:border-ink")}
          >
            {a.id === "tiktok" ? <span>{a.nome}</span> : <LogoMarketplace nome={a.nome} altura={20} />}
          </button>
        ))}
      </div>

      {erro && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}

      {aba === "ml" && contas && <AdsCanal key="ml" canal="ml" contas={contas.ml} />}
      {aba === "shopee" && contas && <AdsCanal key="shopee" canal="shopee" contas={contas.shopee} />}
      {aba === "tiktok" && <AdsTikTokPage />}
      {aba !== "tiktok" && !contas && !erro && <p className="text-sm text-slate-500">Carregando contas…</p>}
    </div>
  );
}
