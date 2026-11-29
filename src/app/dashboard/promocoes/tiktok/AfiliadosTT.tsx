"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { AVISO_PERMISSAO, faltaPermissao, msgErro } from "./util";

type Sonda = { ok: boolean; versao: string | null; resposta: unknown; tentativas: Record<string, string>; pedidos?: { ok: boolean; resposta?: unknown; erro?: string }; pedidosLoja?: { ok: boolean; total?: number; chaves?: string[]; sinais?: { caminho: string; exemplo: string; pedidos: number }[]; erro?: string }; financeiro?: { ok: boolean; sinais?: { caminho: string; exemplo: string }[]; erro?: string } };

// Consulta (só leitura) as colaborações com criadores da loja, que é onde a oferta relâmpago do afiliado nasce.
export default function AfiliadosTT({ loja }: { loja: string }) {
  const [sonda, setSonda] = useState<Sonda | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");

  async function consultar() {
    setLendo(true);
    setErro("");
    try {
      setSonda(await apiFetch<Sonda>(`/api/tiktok/promocoes/afiliados?shop_id=${loja}`));
    } catch (e) {
      setSonda(null);
      setErro(msgErro(e));
    } finally {
      setLendo(false);
    }
  }

  const tentativas = Object.entries(sonda?.tentativas ?? {});
  const semPermissao = tentativas.some(([, v]) => faltaPermissao(v));

  return (
    <div className="card space-y-3">
      <div>
        <p className="font-semibold">Criadores da loja</p>
        <p className="max-w-3xl text-xs text-slate-500">
          A oferta relâmpago do afiliado nasce na colaboração com o criador. Este botão só lê: mostra o que a TikTok responde sobre as colaborações da loja, para eu ligar cada criador à oferta dele. Nada é criado nem alterado.
        </p>
      </div>
      <button className="btn" disabled={lendo} onClick={consultar}>{lendo ? "Consultando…" : "Consultar colaborações com criadores"}</button>
      {erro && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
      {sonda && sonda.ok && (
        <div className="space-y-2">
          <p className="text-sm text-emerald-700">A TikTok respondeu (versão {sonda.versao}).</p>
          <details open className="text-xs text-slate-600">
            <summary className="cursor-pointer font-medium">Resposta da TikTok</summary>
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap">{JSON.stringify(sonda.resposta, null, 2).slice(0, 12000)}</pre>
          </details>
        </div>
      )}
      {sonda?.pedidos && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-sm font-medium">Pedidos de afiliado (vendas por criador)</p>
          {sonda.pedidos.ok ? (
            <details open className="text-xs text-slate-600">
              <summary className="cursor-pointer font-medium">Resposta da TikTok</summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap">{JSON.stringify(sonda.pedidos.resposta, null, 2).slice(0, 12000)}</pre>
            </details>
          ) : faltaPermissao(sonda.pedidos.erro ?? "") ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{AVISO_PERMISSAO} (Permissão “Read Seller Affiliate Collaboration”.)</p>
          ) : (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{sonda.pedidos.erro}</p>
          )}
        </div>
      )}
      {sonda?.pedidosLoja && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-sm font-medium">Pedidos da loja (últimos 7 dias): a TikTok diz de onde veio a venda?</p>
          {sonda.pedidosLoja.ok ? (
            <div className="space-y-2 text-xs text-slate-600">
              <p>{sonda.pedidosLoja.total} pedidos lidos. Campos que lembram LIVE, criador, afiliado ou vídeo:</p>
              {sonda.pedidosLoja.sinais?.length ? (
                <ul className="list-disc pl-5">
                  {sonda.pedidosLoja.sinais.map((x) => <li key={x.caminho}><span className="font-mono">{x.caminho}</span> = {x.exemplo} <span className="text-slate-400">({x.pedidos} {x.pedidos === 1 ? "pedido" : "pedidos"})</span></li>)}
                </ul>
              ) : <p className="font-medium text-amber-700">Nenhum campo desse tipo veio nos pedidos.</p>}
              <details><summary className="cursor-pointer font-medium">Campos de um pedido</summary><p className="mt-1 font-mono">{sonda.pedidosLoja.chaves?.join(", ")}</p></details>
            </div>
          ) : <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{sonda.pedidosLoja.erro}</p>}
        </div>
      )}
      {sonda?.financeiro && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-sm font-medium">Extrato financeiro: a comissão do afiliado vem separada?</p>
          {sonda.financeiro.ok ? (
            <ul className="list-disc pl-5 text-xs text-slate-600">
              {sonda.financeiro.sinais?.map((x) => <li key={x.caminho}><span className="font-mono">{x.caminho}</span> = {x.exemplo}</li>)}
              {!sonda.financeiro.sinais?.length && <li className="font-medium text-amber-700">Nenhum campo de comissão veio.</li>}
            </ul>
          ) : null}
          {sonda.financeiro.erro && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{sonda.financeiro.erro}</p>}
        </div>
      )}
      {sonda && !sonda.ok && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {semPermissao ? <p>{AVISO_PERMISSAO} (Permissão de afiliados do vendedor.)</p> : <p>A TikTok não aceitou a consulta de colaborações:</p>}
          <ul className="list-disc pl-5 text-xs">
            {tentativas.map(([k, v]) => <li key={k}><span className="font-mono">{k}</span>: {v}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
