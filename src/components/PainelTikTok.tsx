"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { sincronizarVendas } from "@/lib/sincronizar";
import { Company, mensagemErro } from "@/lib/types";

type LojaTikTok = {
  shop_id: string;
  shop_name: string | null;
  store_name: string | null;
  seller_name: string | null;
  region: string | null;
  company_id: string | null;
  connected_at: string;
  refresh_expires_at: string | null;
  last_synced_at: string | null;
};

const SQL = `create table if not exists public.tiktok_connections (
  store_id uuid not null references public.stores(id) on delete cascade,
  shop_id text not null,
  shop_name text,
  shop_cipher text,
  shop_code text,
  region text,
  open_id text,
  seller_name text,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  store_name text,
  company_id uuid references public.companies(id) on delete set null,
  primary key (store_id, shop_id)
);
alter table public.tiktok_connections enable row level security;
notify pgrst, 'reload schema';`;

type FuncaoAPI = { chave: string; nome: string; usado: string; estado: "ok" | "sem_permissao" | "indisponivel" | "erro"; detalhe?: string };
type EscopoAPI = { chave: string; nome: string; concedido: boolean | null };
type PermissoesLoja = { shop_id: string; erro?: string; funcoes?: FuncaoAPI[]; escopos?: EscopoAPI[] };

function FuncoesAPI({ lojas }: { lojas: { shop_id: string; shop_name?: string | null; store_name?: string | null }[] }) {
  const [dados, setDados] = useState<PermissoesLoja[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [falha, setFalha] = useState("");
  const chave = lojas.map((l) => l.shop_id).join(",");
  const carregar = useCallback(async () => {
    setCarregando(true);
    setFalha("");
    try {
      const r = await apiFetch<{ lojas: PermissoesLoja[] }>("/api/tiktok/permissoes");
      setDados(r.lojas);
    } catch (e) {
      setFalha(e instanceof Error ? e.message : String(e));
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    if (chave) void carregar();
  }, [chave, carregar]);
  if (!lojas.length) return null;
  const nome = (id: string) => {
    const l = lojas.find((x) => x.shop_id === id);
    return l?.store_name || l?.shop_name || id;
  };
  const cor = { ok: "bg-emerald-50 text-emerald-700", sem_permissao: "bg-red-50 text-red-700", indisponivel: "bg-slate-100 text-slate-600", erro: "bg-amber-50 text-amber-800" } as const;
  const rotulo = { ok: "Ativa", sem_permissao: "Sem permissão", indisponivel: "Indisponível para lojas do Brasil", erro: "Com erro" } as const;
  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900">Funções da API liberadas</h3>
          <p className="text-xs text-slate-500">Teste de leitura em cada função da TikTok Shop. Nada é alterado na loja.</p>
        </div>
        <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={carregar} disabled={carregando}>
          {carregando ? "Testando…" : "Testar de novo"}
        </button>
      </div>
      {falha && <p className="text-sm text-red-700">{falha}</p>}
      {!dados && carregando && <p className="text-sm text-slate-500">Testando as funções…</p>}
      {(dados ?? []).map((l) => (
        <div key={l.shop_id} className="space-y-2">
          {lojas.length > 1 && <p className="text-sm font-medium text-slate-800">{nome(l.shop_id)}</p>}
          {l.erro ? (
            <p className="text-sm text-red-700">{l.erro}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(l.funcoes ?? []).map((f) => (
                <li key={f.chave} className="flex items-start justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{f.nome}</p>
                    <p className="text-xs text-slate-500">{f.usado}</p>
                    {f.estado !== "ok" && f.estado !== "indisponivel" && f.detalhe && <p className="mt-0.5 break-words text-[11px] text-slate-500">{f.detalhe}</p>}
                    {f.estado === "sem_permissao" && <p className="mt-0.5 text-[11px] text-red-700">Peça a permissão no Partner Center e depois use Reconectar.</p>}
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cor[f.estado]}`}>{rotulo[f.estado]}</span>
                </li>
              ))}
            </ul>
          )}
          {l.escopos && (
            <details className="rounded-xl bg-slate-50 p-3 text-xs">
              <summary className="cursor-pointer font-medium text-slate-700">
                Permissões (escopos) do app: {l.escopos.filter((e) => e.concedido).length} concedidas ao token desta loja
              </summary>
              <ul className="mt-2 space-y-1">
                {l.escopos.map((e) => (
                  <li key={e.chave} className="flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <code className="break-all text-[11px] text-slate-800">{e.chave}</code>
                      <span className="ml-1 text-slate-500">· {e.nome}</span>
                    </span>
                    <span className={`shrink-0 font-semibold ${e.concedido ? "text-emerald-700" : e.concedido === false ? "text-red-600" : "text-slate-400"}`}>
                      {e.concedido ? "✓ concedida" : e.concedido === false ? "✗ não concedida" : "?"}
                    </span>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-2 border-t border-slate-200 pt-1">
                  <span><code className="text-[11px] text-slate-800">affiliate…</code><span className="ml-1 text-slate-500">· Afiliados (não existe na lista do app)</span></span>
                </li>
              </ul>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

export default function PainelTikTok({ empresas, aoContar }: { empresas: Company[]; aoContar?: (n: number) => void }) {
  const [lojas, setLojas] = useState<LojaTikTok[]>([]);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [precisaSQL, setPrecisaSQL] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [importando, setImportando] = useState<string | null>(null);
  const [progresso, setProgresso] = useState("");

  const carregar = useCallback(async () => {
    try {
      const r = await apiFetch<{ accounts: LojaTikTok[]; precisaSQL?: boolean }>("/api/tiktok/accounts");
      setLojas(r.accounts);
      setPrecisaSQL(!!r.precisaSQL);
      aoContar?.(r.accounts.length);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, [aoContar]);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("canal") === "tiktok") {
      const c = qs.get("conectado");
      if (c) setAviso(`TikTok Shop conectada! ${c === "1" ? "1 loja autorizada." : `${c} lojas autorizadas.`}`);
      const e = qs.get("erro");
      if (e === "negado") setErro("Você não autorizou o acesso na TikTok Shop.");
      else if (e) setErro("Não foi possível concluir a conexão com a TikTok Shop." + (qs.get("detalhe") ? ` Motivo: ${qs.get("detalhe")}` : " Tente novamente."));
    }
    carregar();
  }, [carregar]);

  async function conectar() {
    setErro("");
    setAviso("");
    try {
      const { url } = await apiFetch<{ url: string }>("/api/tiktok/connect", { method: "POST" });
      setAviso("Abrindo a TikTok Shop para autorizar…");
      window.location.href = url;
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }

  // Importa os pedidos dos últimos 30 dias (só leitura: nada é alterado na loja da TikTok Shop)
  async function importar(l: LojaTikTok) {
    setErro("");
    setAviso("");
    setImportando(l.shop_id);
    setProgresso("Começando…");
    try {
      const r = await sincronizarVendas(30, (t) => setProgresso(t), [l.shop_id]);
      if (r.avisos.length) setErro(r.avisos.join(" · "));
      else setAviso(`Pedidos dos últimos 30 dias importados da ${l.store_name || l.shop_name || "TikTok Shop"}: ${r.vendas} vendas novas ou completadas. Veja em Pedidos. O custo de vendas que já tinham custo não foi alterado.`);
      await carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setImportando(null);
      setProgresso("");
    }
  }

  async function salvar(l: LojaTikTok, campo: "store_name" | "company_id", valor: string) {
    try {
      await apiFetch("/api/tiktok/accounts", { method: "PATCH", body: JSON.stringify({ shop_id: l.shop_id, [campo]: valor }) });
      setLojas((x) => x.map((y) => (y.shop_id === l.shop_id ? { ...y, [campo]: valor || null } : y)));
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }

  async function desconectar(l: LojaTikTok) {
    try {
      await apiFetch("/api/tiktok/disconnect", { method: "POST", body: JSON.stringify({ shop_id: l.shop_id }) });
      setConfirmando(null);
      setAviso(`Loja ${l.store_name || l.shop_name || l.shop_id} removida. As vendas já importadas continuam guardadas.`);
      carregar();
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-600">Conecte sua loja da TikTok Shop para importar os pedidos (somente leitura) e ver taxas, custo, imposto e lucro de cada venda.</p>
        <button className="btn ml-auto" onClick={conectar} disabled={precisaSQL}>+ Conectar TikTok Shop</button>
      </div>

      {aviso && <p className="text-sm text-emerald-800">{aviso}</p>}
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      {importando && progresso && <p className="text-sm text-slate-600">{progresso}</p>}
      {lojas.length > 0 && (
        <p className="text-xs text-slate-500">
          Reconectar abre a TikTok Shop para você autorizar de novo. Use quando o app ganhar permissões novas (como as de promoções) ou quando a autorização estiver perto de vencer. A loja continua a mesma, sem duplicar.
        </p>
      )}

      {precisaSQL && (
        <div className="card space-y-2 border-amber-300 bg-amber-50 text-sm">
          <p className="font-medium text-amber-900">Falta criar a tabela da TikTok Shop no Supabase (uma vez só).</p>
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
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[13px] font-medium text-slate-500">
              <th className="p-3">Nome da sua loja</th>
              <th className="p-3">Loja na TikTok / ID</th>
              <th className="p-3">CNPJ</th>
              <th className="p-3">Conectada em</th>
              <th className="p-3">Autorização expira em</th>
              <th className="p-3">Última importação</th>
              <th className="p-3">Ações</th>
            </tr>
          </thead>
          <tbody>
            {lojas.length === 0 && (
              <tr><td colSpan={7} className="p-6 text-center text-slate-500">Nenhuma loja da TikTok Shop conectada.</td></tr>
            )}
            {lojas.map((l) => (
              <tr key={l.shop_id} className="border-b border-slate-100">
                <td className="p-3">
                  <input className="input py-1" defaultValue={l.store_name ?? ""} placeholder={l.shop_name ?? "Nome"} onBlur={(e) => e.target.value !== (l.store_name ?? "") && salvar(l, "store_name", e.target.value)} />
                </td>
                <td className="p-3">
                  <p>{l.shop_name ?? "—"}</p>
                  <p className="font-mono text-[11px] text-slate-500">{l.shop_id}{l.region ? ` · ${l.region}` : ""}</p>
                </td>
                <td className="p-3">
                  <select className="input py-1" value={l.company_id ?? ""} onChange={(e) => salvar(l, "company_id", e.target.value)}>
                    <option value="">—</option>
                    {empresas.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </td>
                <td className="p-3 text-slate-600">{new Date(l.connected_at).toLocaleString("pt-BR")}</td>
                <td className="p-3 text-slate-600">{l.refresh_expires_at ? new Date(l.refresh_expires_at).toLocaleDateString("pt-BR") : "—"}</td>
                <td className="p-3 text-slate-600">{l.last_synced_at ? new Date(l.last_synced_at).toLocaleString("pt-BR") : "Ainda não importou"}</td>
                <td className="p-3">
                  {confirmando === l.shop_id ? (
                    <span className="flex gap-2">
                      <button className="text-red-700 hover:underline" onClick={() => desconectar(l)}>Confirmar</button>
                      <button className="text-slate-500 hover:underline" onClick={() => setConfirmando(null)}>Cancelar</button>
                    </span>
                  ) : (
                    <span className="flex flex-wrap gap-3">
                      <button className="text-brand hover:underline disabled:opacity-50" onClick={() => importar(l)} disabled={importando !== null}>
                        {importando === l.shop_id ? "Importando…" : "Importar pedidos"}
                      </button>
                      <button
                        className="text-brand hover:underline disabled:opacity-50"
                        onClick={conectar}
                        disabled={precisaSQL || importando !== null}
                        title="Abre a TikTok Shop para autorizar de novo e liberar as permissões novas do app"
                      >
                        Reconectar
                      </button>
                      <button className="text-red-700 hover:underline" onClick={() => setConfirmando(l.shop_id)} disabled={importando !== null}>Remover</button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FuncoesAPI lojas={lojas} />
    </section>
  );
}
