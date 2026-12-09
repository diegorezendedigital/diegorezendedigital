"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import MarcaMP from "@/components/MarcaMP";
import type { Fonte, Mensagem } from "@/app/api/perguntas/route";

const MP_ID: Record<string, string> = { mercado_livre: "mercado_livre", shopee: "shopee", tiktok: "tiktok_shop" };
const MP_NOME: Record<string, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok: "TikTok Shop" };
const CANAL: Record<string, string> = { pergunta: "Pergunta", pos_venda: "Pós-venda", avaliacao: "Avaliação", chat: "Chat" };
const ESTADO: Record<Fonte["estado"], { t: string; c: string }> = {
  ok: { t: "Liberado", c: "bg-emerald-100 text-emerald-700" },
  sem_permissao: { t: "Sem permissão", c: "bg-amber-100 text-amber-800" },
  indisponivel: { t: "Indisponível", c: "bg-slate-200 text-slate-600" },
  erro: { t: "Com erro", c: "bg-red-100 text-red-700" },
};

function quando(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() < 1e11) return "";
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.floor(min / 60)} h`;
  if (min < 43200) return `${Math.floor(min / 1440)} d`;
  return d.toLocaleDateString("pt-BR");
}

export default function PerguntasPage() {
  const [itens, setItens] = useState<Mensagem[]>([]);
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [mp, setMp] = useState("todos");
  const [canal, setCanal] = useState("todos");
  const [conta, setConta] = useState("todas");
  const [mostrar, setMostrar] = useState<"pendentes" | "todas">("pendentes");
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState<string | null>(null);
  const [feitas, setFeitas] = useState<Record<string, string>>({});
  const [msgs, setMsgs] = useState<Record<string, string>>({});
  const [mapa, setMapa] = useState(false);
  const [soEstrelas, setSoEstrelas] = useState(false);
  const [limite, setLimite] = useState(30);
  const ocupado = useRef(false);

  const carregar = useCallback(async (todas: boolean, silencioso = false) => {
    if (ocupado.current) return;
    ocupado.current = true;
    if (!silencioso) setCarregando(true);
    try {
      const j = await apiFetch<{ itens?: Mensagem[]; fontes?: Fonte[] }>(`/api/perguntas${todas ? "?respondidas=1" : ""}`);
      setItens(j.itens ?? []);
      setFontes(j.fontes ?? []);
      setErro("");
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      ocupado.current = false;
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar(mostrar === "todas");
  }, [carregar, mostrar]);
  useEffect(() => {
    const t = setInterval(() => carregar(mostrar === "todas", true), 120_000);
    return () => clearInterval(t);
  }, [carregar, mostrar]);

  useEffect(() => {
    setLimite(30);
  }, [mp, canal, conta, mostrar, busca, soEstrelas]);

  const contas = useMemo(() => Array.from(new Map(fontes.map((f) => [f.conta, f.contaNome])).entries()), [fontes]);
  // Avaliação só com estrelas (4 ou 5, sem comentário): não tem o que responder, então fica escondida até pedir
  const soEstrela = (m: Mensagem) => m.canal === "avaliacao" && !m.texto.trim() && (m.nota ?? 5) >= 4;
  const pendente = useCallback((m: Mensagem) => !m.respondida && !feitas[m.chave], [feitas]);
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const peso = (m: Mensagem) => (m.canal === "avaliacao" ? 1 : 0); // perguntas e mensagens primeiro: o cliente está esperando
    return itens
      .filter(
        (m) =>
          (mp === "todos" || m.mp === mp) &&
          (canal === "todos" || m.canal === canal) &&
          (conta === "todas" || m.conta === conta) &&
          (mostrar === "todas" || pendente(m)) &&
          (soEstrelas || !soEstrela(m)) &&
          (!q || `${m.texto} ${m.produto ?? ""} ${m.autor}`.toLowerCase().includes(q))
      )
      .sort((a, b) => Number(!pendente(a)) - Number(!pendente(b)) || peso(a) - peso(b) || (a.data < b.data ? 1 : -1));
  }, [itens, mp, canal, conta, mostrar, busca, soEstrelas, pendente]);
  // Contagens dos botões (conforme "só pendentes" ou "todas")
  const contaveis = useMemo(() => itens.filter((m) => (mostrar === "todas" || pendente(m)) && (soEstrelas || !soEstrela(m))), [itens, mostrar, soEstrelas, pendente]);
  const nPorMp = (x: string) => contaveis.filter((m) => x === "todos" || m.mp === x).length;
  const nPorCanal = (x: string) => contaveis.filter((m) => x === "todos" || m.canal === x).length;
  const nUrgentes = itens.filter((m) => pendente(m) && m.canal !== "avaliacao").length;
  const nAvaliacoes = itens.filter((m) => pendente(m) && m.canal === "avaliacao" && !soEstrela(m)).length;
  const nEstrelas = itens.filter((m) => pendente(m) && soEstrela(m)).length;

  async function enviar(m: Mensagem) {
    const texto = (rascunho[m.chave] ?? "").trim();
    if (!texto) return;
    setEnviando(m.chave);
    setMsgs((x) => ({ ...x, [m.chave]: "" }));
    try {
      await apiFetch("/api/perguntas/responder", { method: "POST", body: JSON.stringify({ mp: m.mp, conta: m.conta, canal: m.canal, id: m.id, texto, extra: m.extra }) });
      setFeitas((x) => ({ ...x, [m.chave]: texto }));
      setRascunho((x) => ({ ...x, [m.chave]: "" }));
      setAberto(null);
    } catch (e) {
      setMsgs((x) => ({ ...x, [m.chave]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setEnviando(null);
    }
  }

  const chip = (ativo: boolean) => `rounded-full border px-3 py-1 text-xs ${ativo ? "border-slate-800 bg-slate-800 text-white" : "border-slate-300 bg-white text-slate-600"}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">Perguntas e mensagens</h1>
          <p className="text-xs text-slate-500">
            Mercado Livre, Shopee e TikTok Shop em uma só caixa · {nUrgentes} perguntas e mensagens · {nAvaliacoes} avaliações com comentário · atualiza sozinho a cada 2 min
          </p>
        </div>
        <button onClick={() => carregar(mostrar === "todas")} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          {carregando ? "Carregando…" : "Atualizar"}
        </button>
      </div>

      <div className="card space-y-2 p-3">
        <div className="flex flex-wrap gap-1.5">
          {["todos", "mercado_livre", "shopee", "tiktok"].map((x) => (
            <button key={x} onClick={() => setMp(x)} className={chip(mp === x)}>
              {x === "todos" ? "Todos" : MP_NOME[x]} ({nPorMp(x)})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["todos", "pergunta", "pos_venda", "avaliacao", "chat"].map((x) => (
            <button key={x} onClick={() => setCanal(x)} className={chip(canal === x)}>
              {x === "todos" ? "Todos os tipos" : CANAL[x]} ({nPorCanal(x)})
            </button>
          ))}
          {nEstrelas > 0 && (
            <button onClick={() => setSoEstrelas(!soEstrelas)} className={chip(soEstrelas)}>
              {soEstrelas ? "Mostrando" : "Mostrar"} avaliações só com estrelas ({nEstrelas})
            </button>
          )}
          <button onClick={() => setMostrar(mostrar === "pendentes" ? "todas" : "pendentes")} className={chip(mostrar === "todas")}>
            {mostrar === "todas" ? "Mostrando respondidas" : "Só pendentes"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {contas.length > 1 && (
            <select value={conta} onChange={(e) => setConta(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
              <option value="todas">Todas as lojas</option>
              {contas.map(([id, nome]) => (
                <option key={id} value={id}>
                  {nome}
                </option>
              ))}
            </select>
          )}
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar texto, produto, comprador" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
        </div>
      </div>

      {erro && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
      {!carregando && !erro && lista.length === 0 && <div className="card p-6 text-center text-sm text-slate-500">Nada para mostrar com estes filtros.</div>}

      <div className="grid items-start gap-2 lg:grid-cols-2">
        {lista.slice(0, limite).map((m) => {
          const respondido = m.respondida || !!feitas[m.chave];
          const resp = feitas[m.chave] ?? m.resposta;
          const aberta = aberto === m.chave;
          return (
            <div key={m.chave} className={`card p-3 ${m.nota && m.nota <= 3 && !respondido ? "border-l-4 border-red-400" : ""}`}>
              <div className="flex items-start gap-2">
                <MarcaMP mp={MP_ID[m.mp]} tamanho={18} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{CANAL[m.canal]}</span>
                    <span>{m.contaNome}</span>
                    <span>·</span>
                    <span>{m.autor}</span>
                    <span>·</span>
                    <span>{quando(m.data)}</span>
                    {m.nota ? <span className="text-amber-600">{"★".repeat(m.nota)}</span> : null}
                    {m.naoLidas ? <span className="rounded-full bg-red-500 px-1.5 text-white">{m.naoLidas}</span> : null}
                    {respondido && <span className="rounded-full bg-emerald-100 px-1.5 text-emerald-700">respondida</span>}
                  </div>
                  {m.produto && (
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                      {m.imagem && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.imagem} alt="" className="h-7 w-7 shrink-0 rounded object-cover" />
                      )}
                      {m.link ? (
                        <a href={m.link} target="_blank" rel="noreferrer" className="truncate underline">
                          {m.produto}
                        </a>
                      ) : (
                        <span className="truncate">{m.produto}</span>
                      )}
                    </div>
                  )}
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.texto || "(sem texto)"}</p>
                  {resp && (
                    <p className="mt-1.5 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
                      <span className="font-medium">Sua resposta: </span>
                      {resp}
                    </p>
                  )}
                  {!respondido && !aberta && (
                    <button onClick={() => setAberto(m.chave)} className="mt-2 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white">
                      Responder
                    </button>
                  )}
                  {aberta && (
                    <div className="mt-2 space-y-1.5">
                      <textarea
                        autoFocus
                        value={rascunho[m.chave] ?? ""}
                        onChange={(e) => setRascunho((x) => ({ ...x, [m.chave]: e.target.value }))}
                        rows={3}
                        maxLength={m.canal === "pos_venda" ? 350 : 2000}
                        placeholder="Escreva a resposta"
                        className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                      />
                      <div className="flex items-center gap-2">
                        <button disabled={enviando === m.chave || !(rascunho[m.chave] ?? "").trim()} onClick={() => enviar(m)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs text-white disabled:opacity-50">
                          {enviando === m.chave ? "Enviando…" : "Enviar resposta"}
                        </button>
                        <button onClick={() => setAberto(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs">
                          Cancelar
                        </button>
                      </div>
                      {msgs[m.chave] && <p className="text-xs text-red-600">{msgs[m.chave]}</p>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {lista.length > limite && (
        <button onClick={() => setLimite(limite + 30)} className="w-full rounded-lg border border-slate-300 bg-white py-2 text-sm">
          Mostrar mais 30 (faltam {lista.length - limite})
        </button>
      )}

      <div className="card p-3">
        <button onClick={() => setMapa(!mapa)} className="flex w-full items-center justify-between text-left text-sm font-medium">
          <span>Funções da API usadas aqui ({fontes.filter((f) => f.estado === "ok").length}/{fontes.length} liberadas)</span>
          <span className="text-slate-400">{mapa ? "−" : "+"}</span>
        </button>
        {mapa && (
          <div className="mt-2 space-y-1.5">
            {fontes.map((f) => (
              <div key={`${f.mp}${f.conta}${f.chave}`} className="rounded-lg border border-slate-200 p-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <MarcaMP mp={MP_ID[f.mp]} tamanho={14} />
                  <span className="font-medium">{f.contaNome}</span>
                  <span>{f.nome}</span>
                  <span className={`rounded-full px-2 py-0.5 ${ESTADO[f.estado].c}`}>{ESTADO[f.estado].t}</span>
                  <span className="text-slate-500">{f.qtd} itens</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500 break-all">{f.rota}</div>
                {f.detalhe && <div className="mt-0.5 break-words text-[11px] text-slate-600">{f.detalhe}</div>}
                {f.estado === "sem_permissao" && f.mp === "tiktok" && <div className="mt-0.5 text-[11px] text-amber-700">Precisa do escopo seller.customer_service, que a TikTok libera só com aprovação no Partner Center.</div>}
                {f.estado === "sem_permissao" && f.mp === "shopee" && f.chave === "chat" && <div className="mt-0.5 text-[11px] text-amber-700">O chat da Shopee precisa ser liberado para o app na Open Platform (permissão SellerChat).</div>}
              </div>
            ))}
            {fontes.length === 0 && <p className="text-xs text-slate-500">Nenhuma conta conectada.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
