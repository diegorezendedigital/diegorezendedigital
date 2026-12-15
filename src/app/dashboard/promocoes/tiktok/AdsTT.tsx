"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { AVISO_PERMISSAO, faltaPermissao, msgErro } from "./util";

type Campo = { campo: string; origem: "liquidado" | "a liquidar"; veio: number; comValor: number; soma: number };
type Ads = { ok: boolean; liquidados: number; aLiquidar: number; campos: Campo[]; erro?: string };

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Só leitura: confere, nos pedidos reais da loja, se a TikTok informa o custo de anúncio (ADS) em cada pedido.
export default function AdsTT({ loja }: { loja: string }) {
  const [ads, setAds] = useState<Ads | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");

  async function verificar() {
    setLendo(true);
    setErro("");
    try {
      setAds(await apiFetch<Ads>(`/api/tiktok/promocoes/ads?shop_id=${loja}`));
    } catch (e) {
      setAds(null);
      setErro(msgErro(e));
    } finally {
      setLendo(false);
    }
  }

  const achou = ads?.campos.some((c) => c.comValor > 0) ?? false;

  return (
    <div className="card space-y-3">
      <div>
        <p className="font-semibold">Anúncios (ADS)</p>
        <p className="max-w-3xl text-xs text-slate-500">
          Só lê. Confere nos extratos dos seus pedidos reais se a TikTok informa o custo de anúncio por pedido (tarifa do GMV Max e comissão de ADS paga ao criador). Nada é criado nem alterado.
        </p>
      </div>
      <button className="btn" disabled={lendo} onClick={verificar}>{lendo ? "Verificando…" : "Verificar ADS nos pedidos"}</button>
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
      {ads && !ads.ok && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {faltaPermissao(ads.erro ?? "") ? `${AVISO_PERMISSAO} (Permissão “Finance Information”.)` : ads.erro}
        </p>
      )}
      {ads?.ok && (
        <div className="space-y-2 text-xs text-slate-600">
          <p>Li {ads.liquidados} {ads.liquidados === 1 ? "extrato liquidado" : "extratos liquidados"} e {ads.aLiquidar} {ads.aLiquidar === 1 ? "pedido a liquidar" : "pedidos a liquidar"}.</p>
          {ads.campos.length ? (
            <>
              <p className={`font-medium ${achou ? "text-emerald-700" : "text-amber-700"}`}>
                {achou ? "A TikTok informou custo de ADS em pedidos da sua conta." : "O campo de ADS existe no extrato, mas veio zerado nos pedidos lidos."}
              </p>
              <ul className="list-disc space-y-1 pl-5">
                {ads.campos.map((c) => (
                  <li key={`${c.origem}-${c.campo}`}>
                    <span className="font-mono">{c.campo}</span> <span className="text-slate-400">({c.origem})</span>: veio em {c.veio}, com valor em <b>{c.comValor}</b>
                    {c.soma > 0 ? ` · soma ${reais(c.soma)}` : ""}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="font-medium text-amber-700">Nenhum campo de ADS veio nos extratos lidos: a TikTok não informa o custo de anúncio por pedido por aqui.</p>
          )}
          <p className="text-slate-500">Campanhas, gasto e resultado do GMV Max ficam na API de Marketing da TikTok, que este app ainda não usa (precisa de outra autorização).</p>
          {ads.erro && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{ads.erro}</p>}
        </div>
      )}
    </div>
  );
}
