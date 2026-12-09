"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import MarcaMP from "@/components/MarcaMP";
import type { Balao, Conversa, Fonte, MP } from "@/lib/perguntas-tipos";

const MP_ID: Record<MP, string> = { mercado_livre: "mercado_livre", shopee: "shopee", tiktok: "tiktok_shop" };
const MP_NOME: Record<MP, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok: "TikTok Shop" };
const CANAL_NOME: Record<string, string> = { pergunta: "Pergunta", pos_venda: "Pós-venda", avaliacao: "Avaliação", chat: "Chat" };
const LIMITE_TEXTO: Record<string, number> = { pergunta: 2000, pos_venda: 350, avaliacao: 500, chat: 1000 };
const ESTADO: Record<Fonte["estado"], { t: string; c: string }> = {
  ok: { t: "Liberado", c: "bg-emerald-100 text-emerald-700" },
  sem_permissao: { t: "Sem permissão", c: "bg-amber-100 text-amber-800" },
  indisponivel: { t: "Indisponível", c: "bg-slate-200 text-slate-600" },
  erro: { t: "Com erro", c: "bg-red-100 text-red-700" },
};
const ABAS = [
  { id: "todas", nome: "Todas" },
  { id: "pergunta", nome: "Perguntas" },
  { id: "mensagem", nome: "Mensagens" },
  { id: "avaliacao", nome: "Avaliações" },
] as const;
const CORES = ["bg-violet-500", "bg-sky-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-teal-500", "bg-indigo-500", "bg-fuchsia-500"];

const chaveLoja = (mp: string, conta: string) => `${mp}:${conta}`;
const cor = (s: string) => CORES[Array.from(s).reduce((a, c) => a + c.charCodeAt(0), 0) % CORES.length];

function hora(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() < 1e11) return "";
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
function horaCompleta(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() < 1e11) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function Contador({ n, className = "" }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return <span className={`inline-flex min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-[18px] text-white ${className}`}>{n > 99 ? "99+" : n}</span>;
}

function Avatar({ c, badge, tamanho = 40 }: { c: Pick<Conversa, "titulo" | "avatar" | "imagem" | "mp" | "canal">; badge: number; tamanho?: number }) {
  const [falhou, setFalhou] = useState(false);
  const foto = !falhou ? c.avatar || c.imagem : null;
  return (
    <div className="relative shrink-0" style={{ width: tamanho, height: tamanho }}>
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={foto} alt="" onError={() => setFalhou(true)} className="h-full w-full rounded-full object-cover" />
      ) : (
        <div className={`flex h-full w-full items-center justify-center rounded-full text-sm font-semibold text-white ${cor(c.titulo)}`}>{(c.titulo || "?").trim().charAt(0).toUpperCase()}</div>
      )}
      <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-white p-px">
        <MarcaMP mp={MP_ID[c.mp]} tamanho={14} />
      </span>
      <Contador n={badge} className="absolute -left-1 -top-1" />
    </div>
  );
}

export default function PerguntasPage() {
  const [itens, setItens] = useState<Conversa[]>([]);
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [loja, setLoja] = useState("todas"); // "todas" ou mp:conta
  const [aba, setAba] = useState<(typeof ABAS)[number]["id"]>("todas");
  const [mostrar, setMostrar] = useState<"pendentes" | "todas">("pendentes");
  const [ordem, setOrdem] = useState<"recentes" | "antigas">("recentes");
  const [busca, setBusca] = useState("");
  const [soEstrelas, setSoEstrelas] = useState(false);
  const [limite, setLimite] = useState(60);
  const [sel, setSel] = useState<string | null>(null);
  const [selObj, setSelObj] = useState<Conversa | null>(null);
  const [painel, setPainel] = useState(false);
  const [buscados, setBuscados] = useState<Record<string, Balao[]>>({});
  const [erroThread, setErroThread] = useState<Record<string, string>>({});
  const [carregandoThread, setCarregandoThread] = useState<string | null>(null);
  const [locais, setLocais] = useState<Record<string, Balao[]>>({});
  const [respondidas, setRespondidas] = useState<Record<string, number>>({});
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");
  const seq = useRef(0);
  const corpoRef = useRef<HTMLDivElement>(null);
  const selRef = useRef<Conversa | null>(null);

  const buscarThread = useCallback(async (c: Conversa, silencioso: boolean) => {
    if (!silencioso) setCarregandoThread(c.chave);
    try {
      const q = new URLSearchParams({ mp: c.mp, conta: c.conta, canal: c.canal, id: c.id, para: c.extra?.para ?? "" });
      const j = await apiFetch<{ mensagens?: Balao[] }>(`/api/perguntas/conversa?${q}`);
      setBuscados((x) => ({ ...x, [c.chave]: j.mensagens ?? [] }));
      setErroThread((x) => ({ ...x, [c.chave]: "" }));
    } catch (e) {
      setErroThread((x) => ({ ...x, [c.chave]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setCarregandoThread((x) => (x === c.chave ? null : x));
    }
  }, []);

  const carregar = useCallback(
    async (todas: boolean, silencioso = false) => {
      const meu = ++seq.current;
      if (!silencioso) setCarregando(true);
      try {
        const j = await apiFetch<{ conversas?: Conversa[]; fontes?: Fonte[] }>(`/api/perguntas${todas ? "?respondidas=1" : ""}`);
        if (meu !== seq.current) return; // chegou uma consulta mais nova
        setItens(j.conversas ?? []);
        setFontes(j.fontes ?? []);
        setErro("");
        // Conversa de chat aberta: traz as mensagens novas junto
        if (selRef.current?.canal === "chat") buscarThread(selRef.current, true);
      } catch (e) {
        if (meu === seq.current) setErro(e instanceof Error ? e.message : String(e));
      } finally {
        if (meu === seq.current) setCarregando(false);
      }
    },
    [buscarThread]
  );

  useEffect(() => {
    carregar(mostrar === "todas");
  }, [carregar, mostrar]);
  useEffect(() => {
    const t = setInterval(() => carregar(mostrar === "todas", true), 120_000);
    return () => clearInterval(t);
  }, [carregar, mostrar]);
  useEffect(() => {
    setLimite(60);
  }, [loja, aba, mostrar, busca, soEstrelas, ordem]);

  // Quem está esperando resposta (considera o que já respondemos nesta tela)
  const pendente = useCallback((c: Conversa) => c.pendente && !(respondidas[c.chave] && new Date(c.data).getTime() <= respondidas[c.chave]), [respondidas]);
  const badge = useCallback(
    (c: Conversa) => {
      if (!pendente(c)) return 0;
      if (c.canal === "avaliacao") return (c.nota ?? 5) <= 3 ? 1 : 0;
      return Math.max(1, c.naoLidas);
    },
    [pendente]
  );
  // Avaliação só com estrelas (4 ou 5, sem comentário): não tem o que responder, fica escondida até pedir
  const soEstrela = (c: Conversa) => c.canal === "avaliacao" && !(c.mensagens?.[0]?.texto ?? "").trim() && (c.nota ?? 5) >= 4;

  const lojas = useMemo(() => {
    const m = new Map<string, { chave: string; mp: MP; nome: string }>();
    for (const f of fontes) m.set(chaveLoja(f.mp, f.conta), { chave: chaveLoja(f.mp, f.conta), mp: f.mp, nome: f.contaNome });
    return Array.from(m.values());
  }, [fontes]);

  const daAba = useCallback((c: Conversa, a: string) => a === "todas" || (a === "mensagem" ? c.canal === "pos_venda" || c.canal === "chat" : c.canal === a), []);
  const visiveis = useMemo(() => itens.filter((c) => (mostrar === "todas" || pendente(c)) && (soEstrelas || !soEstrela(c))), [itens, mostrar, soEstrelas, pendente]);
  const nPorLoja = (k: string) => itens.filter((c) => pendente(c) && badge(c) > 0 && (k === "todas" || chaveLoja(c.mp, c.conta) === k)).length;
  const nPorAba = (a: string) => visiveis.filter((c) => daAba(c, a) && (loja === "todas" || chaveLoja(c.mp, c.conta) === loja)).length;
  const nEstrelas = itens.filter((c) => pendente(c) && soEstrela(c)).length;

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const peso = (c: Conversa) => (c.canal === "avaliacao" ? 1 : 0); // perguntas e mensagens primeiro: o cliente está esperando
    return visiveis
      .filter((c) => daAba(c, aba) && (loja === "todas" || chaveLoja(c.mp, c.conta) === loja) && (!q || `${c.titulo} ${c.previa} ${c.produto ?? ""} ${c.contaNome}`.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (aba === "todas" && peso(a) !== peso(b)) return peso(a) - peso(b);
        return ordem === "recentes" ? (a.data < b.data ? 1 : -1) : a.data < b.data ? -1 : 1;
      });
  }, [visiveis, aba, loja, busca, ordem, daAba]);

  const aberta = useMemo(() => (sel ? itens.find((c) => c.chave === sel) ?? (selObj?.chave === sel ? selObj : null) : null), [itens, sel, selObj]);
  useEffect(() => {
    selRef.current = aberta;
  }, [aberta]);

  const abrir = useCallback(
    (c: Conversa) => {
      setSel(c.chave);
      setSelObj(c);
      setPainel(false);
      setErroEnvio("");
      if (c.canal === "chat") buscarThread(c, false);
    },
    [buscarThread]
  );

  const mensagens = useMemo<Balao[]>(() => {
    if (!aberta) return [];
    const base = buscados[aberta.chave] ?? aberta.mensagens ?? [];
    const novas = (locais[aberta.chave] ?? []).filter((l) => !base.some((b) => b.de === "vendedor" && b.texto.trim() === l.texto.trim()));
    return [...base, ...novas];
  }, [aberta, buscados, locais]);

  useEffect(() => {
    const el = corpoRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [mensagens.length, sel, carregandoThread]);

  const podeEnviar = !!aberta && (aberta.canal === "chat" || aberta.canal === "pos_venda" || pendente(aberta));

  async function enviar() {
    if (!aberta) return;
    const c = aberta;
    const texto = (rascunho[c.chave] ?? "").trim();
    if (!texto) return;
    setEnviando(true);
    setErroEnvio("");
    try {
      await apiFetch("/api/perguntas/responder", { method: "POST", body: JSON.stringify({ mp: c.mp, conta: c.conta, canal: c.canal, id: c.id, texto, extra: c.extra }) });
      setLocais((x) => ({ ...x, [c.chave]: [...(x[c.chave] ?? []), { id: `local-${Date.now()}`, de: "vendedor", texto, data: new Date().toISOString() }] }));
      setRespondidas((x) => ({ ...x, [c.chave]: Date.now() }));
      setRascunho((x) => ({ ...x, [c.chave]: "" }));
    } catch (e) {
      setErroEnvio(e instanceof Error ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  const problemas = fontes.filter((f) => f.estado !== "ok").length;
  const liberadas = fontes.filter((f) => f.estado === "ok").length;
  const linhaLoja = (ativa: boolean) => `flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm ${ativa ? "bg-brand-light font-semibold text-brand" : "text-slate-700 hover:bg-slate-100"}`;
  const chip = (ativo: boolean) => `shrink-0 rounded-full px-3 py-1 text-xs ${ativo ? "bg-brand font-semibold text-white" : "bg-slate-100 text-slate-600"}`;

  return (
    <div className="card flex h-[calc(100dvh-9rem)] min-h-[480px] overflow-hidden p-0 sm:p-0">
      {/* Lojas (computador) */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-200 p-2 lg:flex">
        <div className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Lojas</div>
        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          <button onClick={() => setLoja("todas")} className={linhaLoja(loja === "todas")}>
            <span className="min-w-0 flex-1 truncate">Todas as lojas</span>
            <Contador n={nPorLoja("todas")} />
          </button>
          {lojas.map((l) => (
            <button key={l.chave} onClick={() => setLoja(l.chave)} className={linhaLoja(loja === l.chave)}>
              <MarcaMP mp={MP_ID[l.mp]} tamanho={16} />
              <span className="min-w-0 flex-1 truncate">{l.nome}</span>
              <Contador n={nPorLoja(l.chave)} />
            </button>
          ))}
        </div>
        <button onClick={() => { setPainel(true); setSel(null); }} className={`mt-2 rounded-xl border px-2.5 py-2 text-left text-xs ${painel ? "border-brand text-brand" : "border-slate-200 text-slate-600"}`}>
          Funções da API · {liberadas}/{fontes.length}
          {problemas > 0 && <span className="ml-1 text-amber-700">({problemas} com problema)</span>}
        </button>
      </aside>

      {/* Lista de conversas */}
      <section className={`min-w-0 flex-1 flex-col lg:w-[22rem] lg:max-w-[22rem] lg:flex-none lg:border-r lg:border-slate-200 ${aberta || painel ? "hidden lg:flex" : "flex"}`}>
        {/* Lojas (celular) */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-slate-200 p-2 lg:hidden">
          <button onClick={() => setLoja("todas")} className={`${chip(loja === "todas")} flex items-center gap-1`}>
            Todas <Contador n={nPorLoja("todas")} />
          </button>
          {lojas.map((l) => (
            <button key={l.chave} onClick={() => setLoja(l.chave)} className={`${chip(loja === l.chave)} flex items-center gap-1`}>
              <MarcaMP mp={MP_ID[l.mp]} tamanho={14} />
              <span className="max-w-[7rem] truncate">{l.nome}</span>
              <Contador n={nPorLoja(l.chave)} />
            </button>
          ))}
          <button onClick={() => { setPainel(true); setSel(null); }} className={chip(false)}>
            API {problemas > 0 ? `(${problemas}!)` : ""}
          </button>
        </div>

        <div className="space-y-2 border-b border-slate-200 p-2">
          <div className="flex gap-1.5">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar comprador, texto ou produto" className="input min-w-0 flex-1 py-1.5" />
            <button onClick={() => carregar(mostrar === "todas")} title="Atualizar" className="rounded-xl border border-slate-200 px-3 text-sm text-slate-600 hover:bg-slate-100">
              {carregando ? "…" : "↻"}
            </button>
          </div>
          <div className="flex gap-1 overflow-x-auto">
            {ABAS.map((a) => (
              <button key={a.id} onClick={() => setAba(a.id)} className={chip(aba === a.id)}>
                {a.nome} <span className="opacity-70">{nPorAba(a.id)}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <button onClick={() => setOrdem(ordem === "recentes" ? "antigas" : "recentes")} className="hover:text-slate-800">
              Fila: {ordem === "recentes" ? "mais recentes" : "mais antigas"} ⇅
            </button>
            <button onClick={() => setMostrar(mostrar === "pendentes" ? "todas" : "pendentes")} className="hover:text-slate-800">
              {mostrar === "todas" ? "Com respondidas" : "Só pendentes"} ⇄
            </button>
          </div>
          {nEstrelas > 0 && (aba === "todas" || aba === "avaliacao") && (
            <button onClick={() => setSoEstrelas(!soEstrelas)} className="text-[11px] text-brand underline">
              {soEstrelas ? "Esconder" : "Mostrar"} avaliações só com estrelas ({nEstrelas})
            </button>
          )}
          {problemas > 0 && (
            <button onClick={() => { setPainel(true); setSel(null); }} className="block w-full rounded-lg bg-amber-50 px-2 py-1 text-left text-[11px] text-amber-800">
              {problemas} {problemas === 1 ? "fonte não respondeu" : "fontes não responderam"} · ver detalhes
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {erro && <div className="m-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{erro}</div>}
          {carregando && itens.length === 0 && <div className="p-6 text-center text-sm text-slate-500">Carregando conversas…</div>}
          {!carregando && !erro && lista.length === 0 && <div className="p-6 text-center text-sm text-slate-500">Nenhuma conversa aqui.</div>}
          {lista.slice(0, limite).map((c) => (
            <button key={c.chave} onClick={() => abrir(c)} className={`flex w-full gap-3 border-b border-slate-100 px-3 py-2.5 text-left hover:bg-slate-50 ${sel === c.chave ? "bg-brand-light/60" : ""}`}>
              <Avatar c={c} badge={badge(c)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium text-slate-900">{c.titulo}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">{hora(c.data)}</span>
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {c.contaNome} · {CANAL_NOME[c.canal]}
                  {c.nota ? <span className="text-amber-500"> · {"★".repeat(c.nota)}</span> : null}
                </div>
                <div className={`truncate text-xs ${pendente(c) ? "text-slate-700" : "text-slate-400"}`}>{c.previa || "(sem texto)"}</div>
              </div>
            </button>
          ))}
          {lista.length > limite && (
            <button onClick={() => setLimite(limite + 60)} className="w-full py-3 text-xs text-brand">
              Mostrar mais ({lista.length - limite})
            </button>
          )}
        </div>
      </section>

      {/* Conversa aberta */}
      <section className={`min-w-0 flex-1 flex-col bg-slate-50/50 ${aberta || painel ? "flex" : "hidden lg:flex"}`}>
        {painel ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-slate-200 bg-white p-3">
              <button onClick={() => setPainel(false)} className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100 lg:hidden">←</button>
              <div className="flex-1 text-sm font-semibold">Funções da API usadas aqui ({liberadas}/{fontes.length} liberadas)</div>
              <button onClick={() => setPainel(false)} className="hidden rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 lg:block">Fechar</button>
            </div>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
              {fontes.map((f) => (
                <div key={`${f.mp}${f.conta}${f.chave}`} className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <MarcaMP mp={MP_ID[f.mp]} tamanho={14} />
                    <span className="font-medium">{f.contaNome}</span>
                    <span>{f.nome}</span>
                    <span className={`rounded-full px-2 py-0.5 ${ESTADO[f.estado].c}`}>{ESTADO[f.estado].t}</span>
                    <span className="text-slate-500">{f.qtd} conversas</span>
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[10px] text-slate-500">{f.rota}</div>
                  {f.detalhe && <div className="mt-0.5 break-words text-[11px] text-slate-600">{f.detalhe}</div>}
                  {f.estado === "sem_permissao" && f.mp === "tiktok" && <div className="mt-0.5 text-[11px] text-amber-700">Precisa do escopo seller.customer_service, que a TikTok libera só com aprovação no Partner Center.</div>}
                  {f.estado === "sem_permissao" && f.mp === "shopee" && f.chave === "chat" && <div className="mt-0.5 text-[11px] text-amber-700">O chat da Shopee precisa ser liberado para o app na Open Platform (permissão SellerChat).</div>}
                </div>
              ))}
              {fontes.length === 0 && <p className="text-xs text-slate-500">Nenhuma conta conectada.</p>}
            </div>
          </div>
        ) : !aberta ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <svg width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true">
              <rect x="14" y="16" width="68" height="56" rx="22" fill="#5B3DF5" fillOpacity="0.9" />
              <path d="M30 72 L26 88 L46 74 Z" fill="#5B3DF5" fillOpacity="0.9" />
              <path d="M34 46 q6 6 12 0" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" fill="none" />
              <path d="M52 46 q6 6 12 0" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            </svg>
            <p className="text-sm text-slate-500">Escolha uma conversa à esquerda para ler e responder.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-slate-200 bg-white p-3">
              <button onClick={() => setSel(null)} className="rounded-lg px-2 py-1 text-lg text-slate-600 hover:bg-slate-100 lg:hidden">←</button>
              <Avatar c={aberta} badge={0} tamanho={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-900">{aberta.titulo}</div>
                <div className="truncate text-[11px] text-slate-500">
                  {aberta.contaNome} · {MP_NOME[aberta.mp]} · {CANAL_NOME[aberta.canal]}
                </div>
              </div>
            </div>
            {aberta.produto && (
              <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                {aberta.imagem && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={aberta.imagem} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
                )}
                {aberta.link ? (
                  <a href={aberta.link} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate underline">
                    {aberta.produto}
                  </a>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{aberta.produto}</span>
                )}
              </div>
            )}

            <div ref={corpoRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {carregandoThread === aberta.chave && mensagens.length === 0 && <div className="py-6 text-center text-xs text-slate-500">Carregando mensagens…</div>}
              {erroThread[aberta.chave] && <div className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{erroThread[aberta.chave]}</div>}
              {aberta.canal === "chat" && !carregandoThread && !erroThread[aberta.chave] && mensagens.length === 0 && <div className="py-6 text-center text-xs text-slate-500">Sem mensagens para mostrar.</div>}
              {mensagens.map((b) => (
                <div key={b.id} className={`flex ${b.de === "vendedor" ? "justify-end" : b.de === "sistema" ? "justify-center" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                      b.de === "vendedor" ? "rounded-br-md bg-brand text-white" : b.de === "sistema" ? "bg-slate-100 text-xs text-slate-500" : "rounded-bl-md bg-white text-slate-800 shadow-soft"
                    }`}
                  >
                    {b.nota ? (
                      <div className="text-amber-400">
                        {"★".repeat(b.nota)}
                        <span className="text-slate-300">{"★".repeat(Math.max(0, 5 - b.nota))}</span>
                      </div>
                    ) : null}
                    {b.midia && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={b.midia} alt="" className="mb-1 max-h-52 rounded-lg" />
                    )}
                    {b.texto || (b.nota ? <span className="opacity-70">Só estrelas, sem comentário</span> : null)}
                    <div className="mt-1 text-[10px] opacity-60">{horaCompleta(b.data)}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 bg-white p-2.5">
              {podeEnviar ? (
                <div className="space-y-1.5">
                  <textarea
                    value={rascunho[aberta.chave] ?? ""}
                    onChange={(e) => setRascunho((x) => ({ ...x, [aberta.chave]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) enviar();
                    }}
                    rows={3}
                    maxLength={LIMITE_TEXTO[aberta.canal] ?? 1000}
                    placeholder={aberta.canal === "avaliacao" ? "Responder a avaliação (a Shopee aceita uma resposta)" : aberta.canal === "pergunta" ? "Responder a pergunta" : "Escreva uma mensagem"}
                    className="input resize-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {(rascunho[aberta.chave] ?? "").length}/{LIMITE_TEXTO[aberta.canal] ?? 1000} · Ctrl+Enter envia
                    </span>
                    <button onClick={enviar} disabled={enviando || !(rascunho[aberta.chave] ?? "").trim()} className="btn py-1.5">
                      {enviando ? "Enviando…" : "Enviar"}
                    </button>
                  </div>
                  {erroEnvio && <p className="text-xs text-red-600">{erroEnvio}</p>}
                </div>
              ) : (
                <p className="py-1 text-center text-xs text-slate-500">{aberta.canal === "avaliacao" ? "Esta avaliação já foi respondida." : "Esta pergunta já foi respondida."}</p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
