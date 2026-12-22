"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import LogoMarketplace from "@/components/LogoMarketplace";
import AfiliadosShopee from "@/components/AfiliadosShopee";
import AfiliadosTikTokPage from "../afiliados-tiktok/page";

// Afiliados dos três marketplaces. TikTok: tela completa (criadores, pedidos, produtos). Shopee: comissão por pedido e AMS. Mercado Livre: aviso.
type Aba = "ml" | "shopee" | "tiktok";
const ABAS: { id: Aba; nome: string }[] = [
  { id: "ml", nome: "Mercado Livre" },
  { id: "shopee", nome: "Shopee" },
  { id: "tiktok", nome: "TikTok Shop" },
];

export default function AfiliadosPage() {
  const [aba, setAba] = useState<Aba>("tiktok");
  const [lojas, setLojas] = useState<{ id: string; nome: string }[] | null>(null);

  useEffect(() => {
    apiFetch<{ accounts: { shop_id: string; shop_name: string | null; store_name?: string | null }[] }>("/api/shopee/accounts")
      .then((r) => setLojas((r.accounts ?? []).map((c) => ({ id: String(c.shop_id), nome: c.store_name || c.shop_name || String(c.shop_id) }))))
      .catch(() => setLojas([]));
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Afiliados</h1>
        <p className="text-sm text-slate-600">Comissões e vendas vindas de afiliados e criadores em cada marketplace.</p>
      </div>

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

      {aba === "ml" && (
        <div className="rounded-2xl border border-line bg-white p-6">
          <h2 className="font-display text-lg font-bold text-slate-900">Afiliados do Mercado Livre</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
            O Mercado Livre não informa, pela API, qual afiliado indicou cada venda nem a comissão paga. Por isso esta aba ainda não tem números. Quando houver uma fonte confiável de dados, ela entra aqui com o mesmo formato do TikTok Shop e da Shopee.
          </p>
        </div>
      )}
      {aba === "shopee" && (lojas ? <AfiliadosShopee lojas={lojas} /> : <p className="text-sm text-slate-500">Carregando lojas…</p>)}
      {aba === "tiktok" && <AfiliadosTikTokPage />}
    </div>
  );
}
