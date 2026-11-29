"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { brl, pct } from "@/lib/types";
import { dataHora, faltaPermissao, AVISO_PERMISSAO, msgErro, TIPOS } from "./util";

type Resultado = {
  em: string;
  simulacao: boolean;
  criada: { id: string; titulo: string; inicio: number; fim: number; itens: number } | null;
  considerados: number;
  entram: number;
  pulados: { nome: string; motivo: string }[];
  amostra: { nome: string; preco: number; preco_promo: number; desconto: number; margem: number }[];
  erros: string[];
  aviso: string;
};
type Regra = {
  id: string; nome: string; tipo: string; desconto_teto: number; duracao_horas: number; so_promo_auto: boolean; ativo: boolean;
  ultima_execucao: string | null; ultimo_resultado: Resultado | null; total_criadas: number;
};
type Rascunho = Partial<Regra>;

const REGRA_NOVA: Rascunho = { nome: "Promoção automática", tipo: "DIRECT_DISCOUNT", desconto_teto: 15, duracao_horas: 24, so_promo_auto: true, ativo: false };
const SQL = `-- Regras do robô de promoções automáticas da TikTok Shop: cria uma promoção por período só com os SKUs que mantêm a margem mínima.
create table if not exists public.tiktok_promo_rules (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  shop_id text not null,
  nome text not null default 'Promoção automática',
  tipo text not null default 'DIRECT_DISCOUNT',   -- DIRECT_DISCOUNT | FIXED_PRICE | FLASHSALE
  desconto_teto numeric not null default 15,      -- desconto máximo (%): cada SKU recebe o maior desconto que mantém a margem mínima dele, até este teto
  duracao_horas int not null default 24,          -- cada promoção criada dura isso; a seguinte começa quando a anterior acaba
  so_promo_auto boolean not null default true,    -- só SKUs com “Promo auto” ligado e margem mínima definida no armazém
  ativo boolean not null default false,
  ultima_execucao timestamptz,
  ultimo_resultado jsonb,
  total_criadas int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists tiktok_promo_rules_store on public.tiktok_promo_rules (store_id, shop_id);
alter table public.tiktok_promo_rules enable row level security;
-- Sem policy de leitura de propósito: só o servidor lê e grava (chave de serviço).
notify pgrst, 'reload schema';`;

function ResultadoCard({ r }: { r: Resultado }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-slate-700">
        {r.simulacao ? "Simulação (nada foi criado na TikTok)" : "Rodada"} de {new Date(r.em).toLocaleString("pt-BR")}: {r.considerados} {r.considerados === 1 ? "SKU olhado" : "SKUs olhados"}, <span className="font-medium text-emerald-700">{r.entram} {r.entram === 1 ? "passa" : "passam"} na margem mínima</span>
        {r.criada ? <>, promoção criada com {r.criada.itens} {r.criada.itens === 1 ? "SKU" : "SKUs"} ({dataHora(r.criada.inicio)} até {dataHora(r.criada.fim)})</> : null}.
      </p>
      {r.aviso && <p className="text-slate-600">{r.aviso}</p>}
      {r.erros.map((e, i) =>
        faltaPermissao(e)
          ? <p key={i} className="text-amber-800">{AVISO_PERMISSAO}</p>
          : <p key={i} className="text-red-700">Erro: {e}</p>
      )}
      {r.amostra.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Produto (primeiros)</th><th className="th text-right">Preço hoje</th><th className="th text-right">Desconto</th><th className="th text-right">Preço na promoção</th><th className="th text-right">Margem</th></tr></thead>
            <tbody>
              {r.amostra.map((a, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="td max-w-[320px] whitespace-normal">{a.nome}</td>
                  <td className="td text-right">{brl(a.preco)}</td>
                  <td className="td text-right">{a.desconto}%</td>
                  <td className="td text-right font-medium">{brl(a.preco_promo)}</td>
                  <td className="td text-right">{pct(a.margem)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.pulados.length > 0 && (
        <details>
          <summary className="cursor-pointer text-slate-600">{r.pulados.length} {r.pulados.length === 1 ? "SKU ficou" : "SKUs ficaram"} de fora (ver motivos)</summary>
          <div className="mt-1 space-y-0.5 text-amber-700">
            {r.pulados.map((p, i) => <p key={i}>{p.nome}: {p.motivo}</p>)}
          </div>
        </details>
      )}
    </div>
  );
}

// Promoção automática: todo dia o robô cria uma promoção só com os SKUs que mantêm a margem mínima
export default function RoboTT({ loja }: { loja: string }) {
  const [regras, setRegras] = useState<Regra[] | null>(null);
  const [precisaSQL, setPrecisaSQL] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [edit, setEdit] = useState<Rascunho | null>(null);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [resultado, setResultado] = useState<{ id: string; r: Resultado } | null>(null);

  const carregar = useCallback(() => {
    apiFetch<{ regras: Regra[]; precisaSQL?: boolean; error?: string }>(`/api/tiktok/promocoes/robo?shop_id=${loja}`)
      .then((r) => {
        setRegras(r.regras);
        setPrecisaSQL(!!r.precisaSQL);
        if (r.error) setMsg(r.error);
      })
      .catch((e) => setMsg(msgErro(e)));
  }, [loja]);
  useEffect(carregar, [carregar]);

  async function salvar() {
    if (!edit) return;
    setOcupado("salvar");
    setMsg("");
    try {
      await apiFetch("/api/tiktok/promocoes/robo", { method: "POST", body: JSON.stringify({ acao: "salvar", regra: { ...edit, shop_id: loja } }) });
      setEdit(null);
      setMsg("Regra salva.");
      carregar();
    } catch (e) {
      setMsg(msgErro(e));
    } finally {
      setOcupado("");
    }
  }

  async function rodar(r: Regra, simular: boolean) {
    if (!simular && !confirm(`Rodar “${r.nome}” agora?\n\nIsso cria uma promoção de verdade na TikTok Shop com os produtos que passarem na margem mínima.`)) return;
    setOcupado(`${simular ? "sim" : "run"}-${r.id}`);
    setMsg("");
    setResultado(null);
    try {
      const x = await apiFetch<{ resultado: Resultado }>("/api/tiktok/promocoes/robo", { method: "POST", body: JSON.stringify({ acao: "rodar", id: r.id, simular }) });
      setResultado({ id: r.id, r: x.resultado });
      if (!simular) carregar();
    } catch (e) {
      setMsg(msgErro(e));
    } finally {
      setOcupado("");
    }
  }

  async function alternar(r: Regra) {
    if (!r.ativo && !confirm(`Ligar “${r.nome}”?\n\nA partir da próxima rodada (todo dia, por volta das 7h50) o robô cria promoções reais na TikTok Shop. Dica: clique em Simular antes para ver o que ele faria.`)) return;
    await apiFetch("/api/tiktok/promocoes/robo", { method: "POST", body: JSON.stringify({ acao: "salvar", regra: { ...r, shop_id: loja, ativo: !r.ativo } }) }).catch((e) => setMsg(msgErro(e)));
    carregar();
  }

  async function excluir(id: string) {
    if (!confirm("Excluir esta regra? As promoções já criadas continuam na TikTok Shop.")) return;
    await apiFetch(`/api/tiktok/promocoes/robo?id=${id}`, { method: "DELETE" }).catch((e) => setMsg(msgErro(e)));
    carregar();
  }

  if (precisaSQL)
    return (
      <div className="card space-y-2 border-amber-300 bg-amber-50 text-sm">
        <p className="font-medium text-amber-900">Falta criar a tabela do robô de promoções no Supabase (uma vez só).</p>
        <p className="text-amber-900">Copie, abra o SQL Editor do Supabase, cole e clique em Run. Depois volte aqui e atualize a página.</p>
        <button
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(SQL);
            setCopiado(true);
          }}
        >
          {copiado ? "Copiado!" : "Copiar o SQL"}
        </button>
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="card text-sm text-slate-600">
        <p>
          Todo dia, por volta das 7h50 (Brasília), o robô olha os produtos da loja e cria uma promoção só com os SKUs que continuam com a margem mínima depois do desconto. Cada SKU recebe o maior desconto que a margem aguenta, até o teto que você definir.
          A promoção seguinte começa quando a anterior termina, então a loja fica coberta sem criar promoção repetida.
        </p>
        <p className="mt-2">
          Ficam de fora: SKU sem custo no armazém, sem folga de margem ou que já está em outra promoção. Por padrão o robô só usa produtos do armazém com “Promo auto” ligada e “Margem mínima da promoção” preenchida.
          Toda regra nasce <span className="font-medium">desligada</span>: use Simular para ver o que ela faria antes de ligar.
        </p>
      </div>
      {msg && <div className="card text-sm">{msg}</div>}
      {!edit && <div className="flex justify-end"><button className="btn" onClick={() => setEdit({ ...REGRA_NOVA })}>Nova regra</button></div>}

      {edit && (
        <div className="card space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Nome (aparece no título da promoção)</label>
              <input className="input" maxLength={22} value={edit.nome ?? ""} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} />
            </div>
            <div>
              <label className="label">Tipo de promoção</label>
              <select className="input" value={edit.tipo ?? "DIRECT_DISCOUNT"} onChange={(e) => setEdit({ ...edit, tipo: e.target.value })}>
                {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Desconto máximo (teto, %)</label>
              <input className="input" inputMode="numeric" value={edit.desconto_teto ?? 15} onChange={(e) => setEdit({ ...edit, desconto_teto: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
              <p className="mt-1 text-[11px] text-slate-500">Cada SKU recebe o maior desconto que mantém a margem mínima dele, sem passar deste teto.</p>
            </div>
            <div>
              <label className="label">Duração de cada promoção (horas)</label>
              <input className="input" inputMode="numeric" value={edit.duracao_horas ?? 24} onChange={(e) => setEdit({ ...edit, duracao_horas: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            </div>
            <label className="flex items-center gap-2 text-sm md:col-span-2">
              <input type="checkbox" checked={edit.so_promo_auto !== false} onChange={(e) => setEdit({ ...edit, so_promo_auto: e.target.checked })} />
              Só produtos com “Promo auto” ligada e margem mínima definida no armazém
            </label>
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={ocupado === "salvar"} onClick={salvar}>{ocupado === "salvar" ? "Salvando…" : "Salvar regra"}</button>
            <button className="btn-ghost" onClick={() => setEdit(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {regras?.length === 0 && !edit && <div className="card text-sm text-slate-500">Nenhuma regra ainda. Clique em “Nova regra”.</div>}
      {regras?.map((r) => (
        <div key={r.id} className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">
                {r.nome}
                <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${r.ativo ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{r.ativo ? "Ligado" : "Desligado"}</span>
              </p>
              <p className="text-sm text-slate-600">
                {TIPOS[r.tipo] ?? r.tipo} · desconto até {r.desconto_teto}% · {r.duracao_horas} h por promoção · {r.so_promo_auto ? "só produtos com Promo auto" : "todos os produtos da loja"}
              </p>
              <p className="text-xs text-slate-500">{r.total_criadas} {r.total_criadas === 1 ? "promoção criada" : "promoções criadas"} no total{r.ultima_execucao ? ` · última rodada ${new Date(r.ultima_execucao).toLocaleString("pt-BR")}` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <button className="btn-ghost" disabled={ocupado !== ""} onClick={() => rodar(r, true)}>{ocupado === `sim-${r.id}` ? "Simulando…" : "Simular"}</button>
              <button className="btn-ghost" disabled={ocupado !== ""} onClick={() => rodar(r, false)}>{ocupado === `run-${r.id}` ? "Rodando…" : "Rodar agora"}</button>
              <button className="btn-ghost" onClick={() => alternar(r)}>{r.ativo ? "Desligar" : "Ligar"}</button>
              <button className="btn-ghost" onClick={() => setEdit({ ...r })}>Editar</button>
              <button className="btn-ghost text-red-700" onClick={() => excluir(r.id)}>Excluir</button>
            </div>
          </div>
          {resultado?.id === r.id ? (
            <div className="rounded-lg bg-slate-50 p-3"><ResultadoCard r={resultado.r} /></div>
          ) : (
            r.ultimo_resultado && (
              <details className="text-sm">
                <summary className="cursor-pointer text-slate-600">
                  Última rodada: {r.ultimo_resultado.criada ? `promoção criada com ${r.ultimo_resultado.criada.itens} SKUs` : "nada criado"}
                  {r.ultimo_resultado.erros.length ? `, ${r.ultimo_resultado.erros.length} ${r.ultimo_resultado.erros.length === 1 ? "erro" : "erros"}` : ""}
                </summary>
                <div className="mt-2 rounded-lg bg-slate-50 p-3"><ResultadoCard r={r.ultimo_resultado} /></div>
              </details>
            )
          )}
        </div>
      ))}
    </div>
  );
}
