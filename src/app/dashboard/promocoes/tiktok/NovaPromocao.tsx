"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { brl, pct } from "@/lib/types";
import { dataHora, faltaPermissao, AVISO_PERMISSAO, msgErro, TIPOS, type Sku } from "./util";

type ItemPlano = {
  produto_id: string; sku_id: string; titulo: string; variacao: string; seller_sku: string; preco: number; estoque: number;
  desconto: number | null; preco_promo: number | null; margem: number | null; minimo: number; ok: boolean; motivo: string;
};
type Plano = { plano: ItemPlano[]; entram: number; fora: number; inicio: number; fim: number; erros: string[]; aviso: string };
type Criada = Plano & { criada: { id: string; itens: number; erros: string[] } };

// Painel de nova promoção: calcula o que entra (margem mínima mantida) e só então cria na TikTok Shop
export default function NovaPromocao({ loja, escolhidos, limpar, aoCriar, tipoInicial }: { loja: string; escolhidos: Sku[]; limpar: () => void; aoCriar: (mensagem: string) => void; tipoInicial?: string }) {
  const [titulo, setTitulo] = useState(() => `Promoção ${new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`);
  const [tipo, setTipo] = useState(tipoInicial || "DIRECT_DISCOUNT");
  useEffect(() => {
    if (tipoInicial) setTipo(tipoInicial);
  }, [tipoInicial]);
  const [modo, setModo] = useState<"maximo" | "fixo">("maximo");
  const [teto, setTeto] = useState("15");
  const [fixo, setFixo] = useState("10");
  const [inicio, setInicio] = useState("");
  const [horas, setHoras] = useState("24");
  const [plano, setPlano] = useState<Plano | null>(null);
  const [ocupado, setOcupado] = useState<"" | "calcular" | "criar">("");
  const [erro, setErro] = useState("");

  // Mudou algo (seleção ou campos): o cálculo anterior não vale mais
  const chave = escolhidos.map((s) => s.sku_id).join(",");
  useEffect(() => {
    setPlano(null);
  }, [chave, tipo, modo, teto, fixo, inicio, horas]);

  const corpo = () => ({
    shop_id: loja,
    itens: escolhidos.map((s) => ({ produto_id: s.produto_id, sku_id: s.sku_id })),
    tipo,
    modo: modo === "maximo" ? { modo: "maximo", teto: Number(teto) } : { modo: "fixo", desconto: Number(fixo) },
    ...(inicio ? { inicio: Math.floor(new Date(inicio).getTime() / 1000) } : {}),
    duracao_horas: Number(horas) || 24,
  });

  async function calcular() {
    setOcupado("calcular");
    setErro("");
    try {
      setPlano(await apiFetch<Plano>("/api/tiktok/promocoes", { method: "POST", body: JSON.stringify({ acao: "planejar", ...corpo() }) }));
    } catch (e) {
      setPlano(null);
      setErro(msgErro(e));
    } finally {
      setOcupado("");
    }
  }

  async function criar() {
    if (!plano || !plano.entram) return;
    if (!confirm(`Criar a promoção “${titulo}” na TikTok Shop com ${plano.entram} ${plano.entram === 1 ? "SKU" : "SKUs"}?\n\nVale de ${dataHora(plano.inicio)} até ${dataHora(plano.fim)}. O preço dos produtos muda de verdade na loja.`)) return;
    setOcupado("criar");
    setErro("");
    try {
      const r = await apiFetch<Criada>("/api/tiktok/promocoes", { method: "POST", body: JSON.stringify({ acao: "criar", titulo, confirmar: true, ...corpo() }) });
      const falhas = r.criada.erros.length ? ` A TikTok recusou: ${r.criada.erros.join("; ")}` : "";
      aoCriar(`Promoção “${titulo}” criada na TikTok com ${r.criada.itens} ${r.criada.itens === 1 ? "SKU" : "SKUs"}, de ${dataHora(r.inicio)} até ${dataHora(r.fim)}.${falhas}`);
    } catch (e) {
      setErro(msgErro(e));
    } finally {
      setOcupado("");
    }
  }

  const nome = (i: ItemPlano) => [i.titulo, i.variacao].filter(Boolean).join(" · ");

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Nova promoção com {escolhidos.length} {escolhidos.length === 1 ? "SKU" : "SKUs"}</p>
          <p className="max-w-3xl text-xs text-slate-500">
            Antes de criar, o sistema lê o preço de agora na TikTok e só deixa entrar o SKU que continua com a margem mínima dele no preço da promoção. Sem custo no armazém, sem folga ou já em outra promoção: fica de fora.
          </p>
        </div>
        <button className="btn-ghost" onClick={limpar}>Limpar seleção</button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className="label">Nome da promoção</label>
          <input className="input" maxLength={50} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        </div>
        <div>
          <label className="label">Tipo</label>
          <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Desconto</label>
          <select className="input" value={modo} onChange={(e) => setModo(e.target.value as "maximo" | "fixo")}>
            <option value="maximo">O maior que mantém a margem mínima de cada SKU</option>
            <option value="fixo">O mesmo desconto para todos</option>
          </select>
        </div>
        <div>
          <label className="label">{modo === "maximo" ? "Desconto máximo (teto, %)" : "Desconto (%)"}</label>
          <input className="input" inputMode="numeric" value={modo === "maximo" ? teto : fixo} onChange={(e) => (modo === "maximo" ? setTeto(e.target.value) : setFixo(e.target.value))} />
        </div>
        <div>
          <label className="label">Duração (horas)</label>
          <input className="input" inputMode="numeric" value={horas} onChange={(e) => setHoras(e.target.value)} />
        </div>
        <div className="md:col-span-3">
          <label className="label">Começa em (deixe vazio para começar em uns 10 minutos)</label>
          <input className="input max-w-xs" type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={ocupado !== ""} onClick={calcular}>{ocupado === "calcular" ? "Calculando…" : "Calcular o que entra"}</button>
        {plano && plano.entram > 0 && (
          <button className="btn" disabled={ocupado !== ""} onClick={criar}>{ocupado === "criar" ? "Criando na TikTok…" : `Criar na TikTok com ${plano.entram} ${plano.entram === 1 ? "SKU" : "SKUs"}`}</button>
        )}
      </div>

      {erro && (faltaPermissao(erro)
        ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{AVISO_PERMISSAO}</div>
        : <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>)}

      {plano && (
        <div className="space-y-2">
          <p className="text-sm">
            <span className="font-medium text-emerald-700">{plano.entram} {plano.entram === 1 ? "entra" : "entram"}</span>
            {plano.fora > 0 && <> · <span className="font-medium text-amber-700">{plano.fora} {plano.fora === 1 ? "fica de fora" : "ficam de fora"}</span></>}
            <span className="text-slate-500"> · de {dataHora(plano.inicio)} até {dataHora(plano.fim)}</span>
          </p>
          {plano.aviso && <p className="text-sm text-amber-800">{plano.aviso}</p>}
          {plano.erros.map((e, i) => <p key={i} className="text-sm text-red-700">{e}</p>)}
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead>
                <tr><th className="th">Produto</th><th className="th text-right">Preço hoje</th><th className="th text-right">Desconto</th><th className="th text-right">Preço na promoção</th><th className="th text-right">Margem</th><th className="th">Situação</th></tr>
              </thead>
              <tbody>
                {plano.plano.map((i) => (
                  <tr key={i.sku_id} className="border-t border-slate-100">
                    <td className="td max-w-[320px] whitespace-normal">{nome(i)}</td>
                    <td className="td text-right">{i.preco > 0 ? brl(i.preco) : "—"}</td>
                    <td className="td text-right">{i.ok && i.desconto != null ? `${i.desconto}%` : "—"}</td>
                    <td className="td text-right font-medium">{i.ok && i.preco_promo != null ? brl(i.preco_promo) : "—"}</td>
                    <td className="td text-right">{i.ok && i.margem != null ? `${pct(i.margem)} (mín. ${pct(i.minimo)})` : "—"}</td>
                    <td className="td whitespace-normal">{i.ok ? <span className="text-emerald-700">Entra</span> : <span className="text-amber-700">Fora: {i.motivo}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
