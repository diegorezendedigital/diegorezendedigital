"use client";

import { Fragment, useEffect, useState } from "react";
import { apiFetch } from "@/lib/supabase/client";
import { brl } from "@/lib/types";
import { dataHora, msgErro, ORIGENS, restante, TIPOS, viva, type Atividade, type ConfigMargem, type Detalhe, type OrigemMargem } from "./util";

const STATUS: Record<string, [string, string]> = {
  ONGOING: ["Acontecendo", "bg-emerald-50 text-emerald-700"],
  NOT_START: ["Programada", "bg-sky-50 text-sky-700"],
  DRAFT: ["Rascunho", "bg-amber-50 text-amber-700"],
  EXPIRED: ["Encerrada", "bg-slate-100 text-slate-500"],
  DEACTIVATED: ["Desativada", "bg-slate-100 text-slate-500"],
};

function Selo({ status }: { status: string }) {
  const [texto, cor]: [string, string] = STATUS[status.toUpperCase()] ?? [status || "—", "bg-slate-100 text-slate-600"];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cor}`}>{texto}</span>;
}

type ItemCopia = { titulo: string; variacao: string; ok: boolean; motivo: string };
type Copia = {
  origem: { id: string; titulo: string };
  titulo: string;
  plano: ItemCopia[];
  entram: number;
  fora: number;
  inicio: number;
  fim: number;
  erros: string[];
  aviso: string;
  criada?: { id: string; itens: number; erros: string[] };
};

const ENCERRA_EM = 24 * 3600;

// Lista de promoções de uma aba, com ver produtos, encerrar e duplicar (a cópia só entra com os SKUs que ainda mantêm a margem mínima)
export default function ListaPromocoes({
  loja,
  atividades,
  carregando,
  vazio,
  nomes,
  destacarFim,
  aoMudar,
  marcar,
  familias,
  vincularFamilia,
  origemAba,
  cfgMargem,
  mudarCfgMargem,
  aviso: avisoPai,
}: {
  loja: string;
  atividades: Atividade[];
  carregando: boolean;
  vazio: string;
  nomes: Map<string, string>;
  destacarFim?: boolean; // mostra quem encerra nas próximas 24 h e o botão de duplicar em lote
  aoMudar: () => void; // recarrega a lista depois de criar/encerrar
  origemAba: Atividade["origem"];
  cfgMargem: ConfigMargem;
  mudarCfgMargem: (c: ConfigMargem) => void;
  familias: Record<string, string>; // cópia -> oferta de origem (família)
  vincularFamilia: (filhos: string[], raiz: string) => void;
  marcar: (id: string, origem: Atividade["origem"] | "") => void; // marca a origem (loja, afiliado ou LIVE) de uma oferta relâmpago
  aviso: (mensagem: string, erro?: boolean) => void;
}) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [detalhes, setDetalhes] = useState<Record<string, Detalhe | { erro: string } | "carregando">>({});
  const [ocupada, setOcupada] = useState("");
  const [lote, setLote] = useState(false);
  const [calcAberto, setCalcAberto] = useState<string | null>(null);

  // Registro das ações (fica salvo neste navegador) para conferir se deu certo ou não
  type Registro = { t: number; ok: boolean; msg: string };
  const [registro, setRegistro] = useState<Registro[]>([]);
  const [verRegistro, setVerRegistro] = useState(false);

  // Barra de progresso: a TikTok não informa o andamento, então a barra é uma estimativa por tempo (sobe e desacelera) e fecha em 100% ao terminar
  const [prog, setProg] = useState<{ titulo: string; t0: number; fim: boolean } | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!prog || prog.fim) return;
    const id = setInterval(() => setTick((n) => n + 1), 400);
    return () => clearInterval(id);
  }, [prog]);
  const iniciarProg = (titulo: string) => setProg({ titulo, t0: Date.now(), fim: false });
  const terminarProg = () => {
    setProg((p) => (p ? { ...p, fim: true } : p));
    setTimeout(() => setProg(null), 1200);
  };
  useEffect(() => {
    try {
      setRegistro(JSON.parse(localStorage.getItem("promo-registro") || "[]"));
    } catch {
      /* sem registro salvo */
    }
  }, []);
  function aviso(mensagem: string, erro?: boolean) {
    const novo = [{ t: Math.floor(Date.now() / 1000), ok: !erro, msg: mensagem }, ...registro].slice(0, 40);
    setRegistro(novo);
    try {
      localStorage.setItem("promo-registro", JSON.stringify(novo));
    } catch {
      /* ignora */
    }
    avisoPai(mensagem, erro);
  }

  useEffect(() => {
    setAberta(null);
    setDetalhes({});
  }, [loja]);

  const cfgDe = (o: Atividade["origem"]) => cfgMargem[(o === "afiliado" || o === "live" ? o : "relampago") as OrigemMargem];
  // Muda a configuração (ou a origem da oferta aberta): a margem é recalculada na TikTok/servidor com os novos percentuais
  const chaveCfg = `${origemAba}:${cfgDe(origemAba).comissao}:${cfgDe(origemAba).ads}`;
  useEffect(() => {
    setDetalhes({});
    if (aberta) void carregarDetalhe(aberta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveCfg]);

  async function verProdutos(id: string) {
    if (aberta === id) return setAberta(null);
    setAberta(id);
    const atual = detalhes[id];
    if (atual && atual !== "carregando" && !("erro" in atual)) return;
    await carregarDetalhe(id);
  }

  async function carregarDetalhe(id: string) {
    setDetalhes((d) => ({ ...d, [id]: "carregando" }));
    try {
      const c = cfgDe(origemAba);
      const r = await apiFetch<Detalhe>(`/api/tiktok/promocoes/${encodeURIComponent(id)}?shop_id=${loja}&afiliado=${c.comissao}&ads=${c.ads}`);
      setDetalhes((d) => ({ ...d, [id]: r }));
    } catch (e) {
      setDetalhes((d) => ({ ...d, [id]: { erro: msgErro(e) } }));
    }
  }

  async function encerrar(a: Atividade) {
    if (!confirm(`Encerrar a promoção “${a.titulo || a.id}”?\n\nOs produtos voltam ao preço normal na TikTok Shop.`)) return;
    setOcupada(a.id);
    try {
      await apiFetch("/api/tiktok/promocoes", { method: "POST", body: JSON.stringify({ acao: "encerrar", shop_id: loja, id: a.id }) });
      aviso(`Promoção “${a.titulo || a.id}” encerrada.`);
      aoMudar();
    } catch (e) {
      aviso(msgErro(e), true);
    } finally {
      setOcupada("");
    }
  }

  const chamar = (id: string, criar: boolean, inicio?: number) =>
    apiFetch<Copia>("/api/tiktok/promocoes", { method: "POST", body: JSON.stringify({ acao: "duplicar", shop_id: loja, id, criar, ...(criar ? { confirmar: true } : {}), ...(inicio ? { inicio } : {}) }) });

  const resumoCopia = (c: Copia) => {
    const motivos = c.plano.filter((i) => !i.ok).slice(0, 3).map((i) => `• ${[i.titulo, i.variacao].filter(Boolean).join(" · ")}: ${i.motivo}`);
    return `${c.entram} ${c.entram === 1 ? "SKU entra" : "SKUs entram"}${c.fora ? `, ${c.fora} ${c.fora === 1 ? "fica de fora" : "ficam de fora"}` : ""}. Vale de ${dataHora(c.inicio)} até ${dataHora(c.fim)}.${motivos.length ? `\n\nPor exemplo, ficam de fora:\n${motivos.join("\n")}` : ""}`;
  };

  async function duplicar(a: Atividade) {
    setOcupada(a.id);
    try {
      const c = await chamar(a.id, false);
      if (!c.entram) {
        aviso(`Nada a duplicar em “${a.titulo}”: ${resumoCopia(c).split("\n")[0]} ${c.aviso}`.trim(), true);
        return;
      }
      if (a.tipo === "FLASHSALE") {
        const ini = dataHora(c.inicio);
        const fim14 = dataHora(c.inicio + 12 * 86400 - 60);
        if (!confirm(`Duplicar “${a.titulo}” com os MESMOS valores praticados (sem recalcular margem)?\n\n${c.entram} ${c.entram === 1 ? "SKU entra" : "SKUs entram"}.\nComeça 1 minuto depois do fim da oferta atual: ${ini}.\nFica no ar por 12 dias, de uma vez só, até ${fim14}.\nTodos os SKUs entram com R$ 0,01 a menos que o valor praticado (a TikTok exige preço menor que o menor dos últimos 30 dias).\n\nSe a TikTok não aceitar os 12 dias, nada é criado e o Registro mostra o motivo.`)) return;
        setOcupada("");
        await rodarRepetir(a, 1, 12, ["*"], undefined, undefined, undefined, true);
        return;
      }
      if (!confirm(`Duplicar “${a.titulo}” como “${c.titulo}”?\n\n${resumoCopia(c)}\n\nO preço dos produtos muda de verdade na loja.`)) return;
      iniciarProg(`Duplicando “${a.titulo}”`);
      const r = await chamar(a.id, true, c.inicio);
      terminarProg();
      const falhas = r.criada?.erros.length ? ` A TikTok recusou: ${r.criada.erros.join("; ")}` : "";
      aviso(`“${r.titulo}” criada com ${r.criada?.itens ?? 0} ${(r.criada?.itens ?? 0) === 1 ? "SKU" : "SKUs"}, de ${dataHora(r.inicio)} até ${dataHora(r.fim)}.${falhas}`);
      aoMudar();
    } catch (e) {
      aviso(msgErro(e), true);
    } finally {
      setOcupada("");
    }
  }

  // Repetir: agenda as próximas edições, uma começando quando a outra termina (a TikTok troca o preço sozinha na hora marcada)
  const [repetindo, setRepetindo] = useState<{ a: Atividade; c: Copia; vezes: number; dias: number } | null>(null);

  async function repetir(a: Atividade) {
    setOcupada(a.id);
    try {
      const c = await chamar(a.id, false);
      if (!c.entram) {
        aviso(`Nada a repetir em “${a.titulo}”: ${resumoCopia(c).split("\n")[0]} ${c.aviso}`.trim(), true);
        return;
      }
      setRepetindo({ a, c, vezes: 3, dias: Math.min(14, Math.max(1, Math.round((c.fim - c.inicio) / 86400))) });
    } catch (e) {
      aviso(msgErro(e), true);
    } finally {
      setOcupada("");
    }
  }

  async function confirmarRepetir(igual = false) {
    if (!repetindo) return;
    const { a } = repetindo;
    const vezes = igual ? 1 : repetindo.vezes;
    const dias = igual ? Math.min(14, Math.max(1, Math.round((repetindo.c.fim - repetindo.c.inicio) / 86400))) : repetindo.dias;
    setRepetindo(null);
    await rodarRepetir(a, vezes, dias, [], undefined, undefined, vezes * dias);
  }

  type RespRepetir = { criadas: { id?: string; titulo: string; inicio: number; fim: number; itens: number; erros?: string[] }[]; parou: string; ajuste?: { skus: string[]; inicio: number; alvoFim?: number; restantes: number } };
  async function rodarRepetir(a: Atividade, vezes: number, dias: number, ajustar: string[], inicio: number | undefined, alvoFim?: number, cobrirDias?: number, exato?: boolean) {
    setOcupada(a.id);
    iniciarProg(`Duplicando “${a.titulo}”`);
    try {
      const r = await apiFetch<RespRepetir>("/api/tiktok/promocoes", { method: "POST", body: JSON.stringify({ acao: "repetir", shop_id: loja, id: a.id, vezes, dias, confirmar: true, ...(ajustar.length ? { ajustar } : {}), ...(inicio ? { inicio } : {}), ...(alvoFim ? { alvo_fim: alvoFim } : {}), ...(cobrirDias ? { cobrir_dias: cobrirDias } : {}), ...(exato ? { exato: true } : {}) }) });
      if (a.origem === "afiliado" || a.origem === "live") r.criadas.forEach((x) => x.id && marcar(x.id, a.origem));
      vincularFamilia(r.criadas.map((x) => x.id ?? "").filter(Boolean), familias[a.id] ?? a.id);
      const ultima = r.criadas[r.criadas.length - 1];
      const det = r.criadas.map((x) => `• ${dataHora(x.inicio)} → ${dataHora(x.fim)}: ${x.itens} SKUs${x.erros?.length ? ` (recusados: ${x.erros.join("; ")})` : ""}`).join("\n");
      aviso(`Repetir “${a.titulo}”: ${r.criadas.length} ${r.criadas.length === 1 ? "edição agendada" : "edições agendadas"}${cobrirDias || alvoFim ? "" : ` de ${vezes}`}${ultima ? `, até ${dataHora(ultima.fim)}` : ""}.${det ? `\n${det}` : ""}${r.parou ? `\nParou: ${r.parou}` : ""}`, !r.criadas.length || !!r.parou);
      aoMudar();
      terminarProg();
      if (r.ajuste) {
        const n = r.ajuste.skus.length;
        if (confirm(`A TikTok só aceita oferta relâmpago com preço menor que o menor preço dos últimos 30 dias.\n\n${n} ${n === 1 ? "SKU precisa" : "SKUs precisam"} de R$ 0,01 a menos (a margem mínima continua valendo).\n\nA edição NÃO foi criada pela metade. Diminuir R$ 0,01 nesses SKUs e criar ${r.ajuste.restantes} ${r.ajuste.restantes === 1 ? "edição" : "edições"} com todos os itens?`)) {
          await rodarRepetir(a, r.ajuste.restantes, dias, r.ajuste.skus, r.ajuste.inicio, r.ajuste.alvoFim);
          return;
        }
        aviso("Repetição cancelada: nada foi criado com itens faltando.", true);
      }
    } catch (e) {
      aviso(msgErro(e), true);
    } finally {
      terminarProg();
      setOcupada("");
    }
  }

  const agora = Math.floor(Date.now() / 1000);
  const encerrando = atividades.filter((a) => /^ONGOING/i.test(a.status) && a.fim > agora && a.fim - agora <= ENCERRA_EM);

  // Duplica de uma vez as que encerram em 24 h: calcula todas, pergunta uma vez e só então cria
  async function duplicarEncerrando() {
    const alvo = encerrando.slice(0, 6);
    if (!alvo.length) return;
    setLote(true);
    try {
      const calculos: { a: Atividade; c: Copia }[] = [];
      const semNada: string[] = [];
      for (const a of alvo) {
        try {
          const c = await chamar(a.id, false);
          if (c.entram) calculos.push({ a, c });
          else semNada.push(a.titulo);
        } catch (e) {
          semNada.push(`${a.titulo} (${msgErro(e)})`);
        }
      }
      if (!calculos.length) {
        aviso(`Nenhuma das que encerram em 24 h pôde ser duplicada: ${semNada.join("; ")}`, true);
        return;
      }
      const linhas = calculos.map(({ a, c }) => `• ${a.titulo}: ${c.entram} ${c.entram === 1 ? "SKU" : "SKUs"} (de ${dataHora(c.inicio)} até ${dataHora(c.fim)})`).join("\n");
      if (!confirm(`Duplicar ${calculos.length} ${calculos.length === 1 ? "promoção" : "promoções"} que encerram em até 24 h?\n\n${linhas}${semNada.length ? `\n\nFicam sem cópia: ${semNada.length}` : ""}\n\nOs preços mudam de verdade na loja.`)) return;
      let feitas = 0;
      const erros: string[] = [];
      for (const { a, c } of calculos) {
        try {
          const r = await chamar(a.id, true, c.inicio);
          if (r.criada?.id) feitas++;
          if (r.criada?.erros.length) erros.push(`${a.titulo}: ${r.criada.erros.join("; ")}`);
        } catch (e) {
          erros.push(`${a.titulo}: ${msgErro(e)}`);
        }
      }
      aviso(`${feitas} ${feitas === 1 ? "promoção duplicada" : "promoções duplicadas"}.${erros.length ? ` Problemas: ${erros.join(" | ")}` : ""}`, feitas === 0);
      aoMudar();
    } finally {
      setLote(false);
    }
  }

  const colunas = 6;
  const modalRepetir = repetindo && (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setRepetindo(null)}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold">Repetir “{repetindo.a.titulo}”</h3>
        <p className="mt-2 text-sm text-slate-600">
          Mesmos preços e mesma margem mínima. A primeira edição começa quando esta termina ({dataHora(repetindo.c.inicio)}) e as seguintes vão emendando, sem intervalo.
        </p>
        <p className="mt-2 text-sm text-slate-600">{resumoCopia(repetindo.c).split("\n")[0].replace(/ Vale de.*$/, "")}</p>
        <label className="mt-3 block text-sm">
          Quantos dias cada edição fica no ar:
          <select className="input ml-2 !w-auto" value={repetindo.dias} onChange={(e) => setRepetindo({ ...repetindo, dias: Number(e.target.value) })}>
            {Array.from({ length: 14 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n} {n === 1 ? "dia" : "dias"}</option>
            ))}
          </select>
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Quantas edições seguidas:</span>
          {[1, 2, 3, 5, 7].map((n) => (
            <button key={n} type="button" className={n === repetindo.vezes ? "btn" : "btn-ghost"} onClick={() => setRepetindo({ ...repetindo, vezes: n })}>{n}</button>
          ))}
        </div>
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          {repetindo.vezes} × {repetindo.dias} {repetindo.dias === 1 ? "dia" : "dias"} = <b>{repetindo.vezes * repetindo.dias} dias</b> no ar<br />
          De {dataHora(repetindo.c.inicio)} até {dataHora(repetindo.c.inicio + repetindo.vezes * repetindo.dias * 86400 - 60)}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setRepetindo(null)}>Cancelar</button>
          <button type="button" className="btn-ghost" title="Uma edição, com a mesma duração, os mesmos preços e a mesma margem" onClick={() => confirmarRepetir(true)}>Continuar sem alterar (1 edição, mesmos valores)</button>
          <button type="button" className="btn" onClick={() => confirmarRepetir()}>Continuar ({repetindo.vezes} × {repetindo.dias} {repetindo.dias === 1 ? "dia" : "dias"})</button>
        </div>
        <p className="mt-3 text-xs text-slate-500">Os preços trocam sozinhos nos horários marcados. Para desfazer, encerre a edição agendada.</p>
      </div>
    </div>
  );

  // Família: a oferta de origem e, logo abaixo, as cópias dela (vínculo salvo ao duplicar; as antigas são reconhecidas pelo título)
  const SUFIXO_COPIA = / · \d\d-\d\d \d\dh\d\d.*$/;
  const raizDe = (a: Atividade): string | null => {
    if (familias[a.id]) return familias[a.id];
    if (!SUFIXO_COPIA.test(a.titulo)) return null;
    const base = a.titulo.replace(SUFIXO_COPIA, "").trim();
    if (base.length < 10) return null;
    const pai = atividades.filter((p) => p.id !== a.id && !SUFIXO_COPIA.test(p.titulo) && p.titulo.startsWith(base) && p.inicio < a.inicio).sort((x, y) => x.inicio - y.inicio)[0];
    return pai?.id ?? null;
  };
  const ids = new Set(atividades.map((x) => x.id));
  const filhosDe = new Map<string, Atividade[]>();
  const soltas: Atividade[] = [];
  atividades.forEach((a) => {
    const r = raizDe(a);
    if (r && r !== a.id && ids.has(r)) filhosDe.set(r, [...(filhosDe.get(r) ?? []), a]);
    else soltas.push(a);
  });
  const ordenadas: { a: Atividade; copia: boolean; filhos: Atividade[]; deFora: boolean }[] = [];
  soltas.forEach((a) => {
    const fs = (filhosDe.get(a.id) ?? []).sort((x, y) => x.inicio - y.inicio);
    ordenadas.push({ a, copia: false, filhos: fs, deFora: !!familias[a.id] && !ids.has(familias[a.id]) });
    fs.forEach((f) => ordenadas.push({ a: f, copia: true, filhos: [], deFora: false }));
  });

  return (
    <div className="space-y-3">
      {modalRepetir}
      {prog && (() => {
        const seg = (Date.now() - prog.t0) / 1000;
        const pct = prog.fim ? 100 : Math.min(92, Math.round(92 * (1 - Math.exp(-seg / 25))));
        const etapa = prog.fim ? "Concluído" : seg < 5 ? "Lendo a oferta e os produtos" : seg < 15 ? "Criando a promoção na TikTok" : seg < 40 ? "Adicionando os produtos" : "Conferindo com a TikTok (pode levar até 1 minuto)";
        return (
          <div className="card p-3 text-sm" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="flex items-center justify-between gap-3">
              <b>{prog.titulo}</b>
              <span className="text-slate-500">{etapa} · {Math.floor(seg)} s</span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-violet-600 transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-1 text-right text-xs text-slate-500">{pct}% (estimativa)</div>
          </div>
        );
      })()}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => setVerRegistro((v) => !v)}>{verRegistro ? "Fechar registro" : `Registro (${registro.length})`}</button>
        <button type="button" className="btn-ghost" onClick={aoMudar}>Atualizar lista</button>
      </div>
      {verRegistro && (
        <div className="card max-h-72 space-y-2 overflow-y-auto p-3 text-sm">
          {registro.length ? registro.map((r, i) => (
            <div key={i} className={`rounded-lg p-2 ${r.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
              <b>{r.ok ? "Deu certo" : "Não deu certo"}</b> · {dataHora(r.t)}
              <div className="whitespace-pre-line">{r.msg}</div>
            </div>
          )) : <p className="text-slate-500">Nenhuma ação registrada ainda.</p>}
          {registro.length > 0 && <button type="button" className="btn-ghost" onClick={() => { setRegistro([]); try { localStorage.removeItem("promo-registro"); } catch { /* ignora */ } }}>Limpar registro</button>}
        </div>
      )}
      {(origemAba === "relampago" || origemAba === "afiliado" || origemAba === "live") && (
        <div className="card flex flex-wrap items-end gap-4 p-3 text-sm">
          <div>
            <b>Margem · {origemAba === "afiliado" ? "Afiliado" : origemAba === "live" ? "LIVE" : "Loja"}</b>
            <span className="block text-xs text-slate-500">Custos extras descontados da margem dos produtos desta aba (% do preço na promoção)</span>
          </div>
          <label className="text-xs text-slate-600">
            Comissão do afiliado (%)
            <input type="number" min={0} max={60} step={0.5} className="input mt-1 block !w-28" value={cfgDe(origemAba).comissao} onChange={(e) => mudarCfgMargem({ ...cfgMargem, [origemAba]: { ...cfgDe(origemAba), comissao: Math.min(60, Math.max(0, Number(e.target.value) || 0)) } })} />
          </label>
          <label className="text-xs text-slate-600">
            Anúncio / ROAS (%)
            <input type="number" min={0} max={60} step={0.5} className="input mt-1 block !w-28" value={cfgDe(origemAba).ads} onChange={(e) => mudarCfgMargem({ ...cfgMargem, [origemAba]: { ...cfgDe(origemAba), ads: Math.min(60, Math.max(0, Number(e.target.value) || 0)) } })} />
          </label>
        </div>
      )}
      {destacarFim && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-slate-600">
            {atividades.filter((a) => /^ONGOING/i.test(a.status)).length} acontecendo ·{" "}
            <span className={encerrando.length ? "font-medium text-amber-700" : ""}>{encerrando.length} {encerrando.length === 1 ? "encerra" : "encerram"} em até 24 h</span>
          </span>
          {encerrando.length > 0 && (
            <button className="btn" disabled={lote || !!ocupada} onClick={duplicarEncerrando}>
              {lote ? "Duplicando…" : `Duplicar as que encerram em 24 h (${Math.min(encerrando.length, 6)})`}
            </button>
          )}
        </div>
      )}
      <div className="card overflow-x-auto p-0 tabela-pro">
        {carregando ? (
          <p className="p-5 text-sm text-slate-500">Carregando…</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Promoção</th><th className="th">Tipo</th><th className="th">Início</th><th className="th">Fim</th><th className="th">Situação</th><th className="th"></th>
              </tr>
            </thead>
            <tbody>
              {atividades.length ? (
                ordenadas.map(({ a, copia, filhos, deFora }) => {
                  const d = detalhes[a.id];
                  const falta = /^ONGOING/i.test(a.status) ? restante(a.fim, agora) : "";
                  const logo = destacarFim && a.fim > agora && a.fim - agora <= ENCERRA_EM && /^ONGOING/i.test(a.status);
                  return (
                    <Fragment key={a.id}>
                      <tr className={`border-t border-slate-100 ${logo ? "bg-amber-50/60" : copia ? "bg-indigo-50/30" : ""}`}>
                        <td className={`td font-medium ${copia ? "pl-8" : ""}`}>
                          {copia && <span className="mr-1 text-slate-400">↳</span>}
                          {a.titulo || a.id}
                          {filhos.length > 0 && (
                            <span className="mt-0.5 block text-xs font-normal text-indigo-700">
                              Família: esta oferta + {filhos.length} {filhos.length === 1 ? "cópia" : "cópias"} · {dataHora(a.inicio)} até {dataHora(Math.max(a.fim, ...filhos.map((f) => f.fim)))}
                            </span>
                          )}
                          {copia && <span className="block text-xs font-normal text-indigo-700">Cópia da oferta acima</span>}
                          {deFora && <span className="block text-xs font-normal text-indigo-700">Cópia de uma oferta de origem que não está nesta lista (veja em Encerradas)</span>}
                          <span className="block text-xs font-normal text-slate-500">{ORIGENS[a.origem]}</span>
                          {a.tipo === "FLASHSALE" && (
                            <label className="mt-1 block text-xs font-normal text-slate-500">
                              Origem:{" "}
                              <select className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs" value={a.origem} onChange={(e) => marcar(a.id, e.target.value as Atividade["origem"])}>
                                <option value="relampago">Loja</option>
                                <option value="afiliado">Afiliado</option>
                                <option value="live">LIVE</option>
                              </select>
                            </label>
                          )}
                        </td>
                        <td className="td">{TIPOS[a.tipo] ?? a.tipo}{a.nivel === "VARIATION" ? " · por variação" : ""}</td>
                        <td className="td">{dataHora(a.inicio)}</td>
                        <td className="td">{dataHora(a.fim)}{falta && <span className={`block text-xs ${logo ? "font-medium text-amber-700" : "text-slate-500"}`}>encerra em {falta}</span>}</td>
                        <td className="td"><Selo status={a.status} /></td>
                        <td className="td whitespace-nowrap text-right">
                          <button className="btn-ghost" onClick={() => verProdutos(a.id)}>{aberta === a.id ? "Fechar" : "Ver produtos"}</button>
                          {a.tipo && TIPOS[a.tipo] && (
                            <button className="btn-ghost ml-1" disabled={ocupada === a.id || lote} onClick={() => duplicar(a)}>{ocupada === a.id ? "Aguarde…" : "Duplicar"}</button>
                          )}
                          {viva(a.status) && (
                            <button className="btn-ghost ml-1 text-red-700" disabled={ocupada === a.id || lote} onClick={() => encerrar(a)}>Encerrar</button>
                          )}
                        </td>
                      </tr>
                      {aberta === a.id && (
                        <tr className="bg-slate-50">
                          <td className="td" colSpan={colunas}>
                            {d === "carregando" || !d ? (
                              <span className="text-slate-500">Carregando produtos…</span>
                            ) : "erro" in d ? (
                              <span className="text-red-700">{d.erro}</span>
                            ) : (
                              <div className="space-y-3">
                                {d.itens.length > 0 && (() => {
                                  const prods = new Set(d.itens.map((i) => i.produto_id || i.id)).size;
                                  const porSku = d.itens.every((i) => i.nivel === "sku");
                                  const unid = d.itens.reduce((t, i) => t + (i.limite ?? 0), 0);
                                  const semLim = d.itens.filter((i) => i.limite == null).length;
                                  const cli = Array.from(new Set(d.itens.map((i) => (i.limite_por_cliente == null ? "sem limite" : String(i.limite_por_cliente)))));
                                  const prod0 = (d.amostra ?? {}) as Record<string, unknown>;
                                  const extras = Object.entries(prod0).filter(([k, v]) => k !== "id" && k !== "skus" && typeof v !== "object").map(([k, v]) => `${k}: ${String(v)}`);
                                  return (
                                    <div className="rounded-lg bg-white p-3 text-sm text-slate-700">
                                      <b>Estrutura da oferta</b>
                                      <ul className="mt-1 list-disc pl-5">
                                        <li>Nível: {porSku ? "por variação (SKU)" : "por produto"} · {prods} {prods === 1 ? "produto" : "produtos"}, {d.itens.length} {d.itens.length === 1 ? "item" : "itens"}</li>
                                        <li>Unidades reservadas: {unid} no total{semLim ? ` (${semLim} ${semLim === 1 ? "item" : "itens"} sem limite, usando o estoque normal)` : ""}</li>
                                        <li>Limite por cliente: {cli.join(", ")}</li>
                                        {extras.length > 0 && <li>Campos do produto: {extras.join(" · ")}</li>}
                                      </ul>
                                    </div>
                                  );
                                })()}
                                {d.itens.length === 0 ? (
                                  <span className="text-slate-500">Nenhum produto nesta promoção.</span>
                                ) : (
                                  (() => {
                                                                        const temMargem = d.itens.some((i) => i.margem != null);
                                    return (
                                      <>
                                        {d.erro_itens && <p className="text-xs text-amber-700">Não consegui ler SKU, nome e margem: {d.erro_itens}</p>}
                                        <p className="text-xs text-slate-600">
                                          Margem com {cfgDe(a.origem).comissao}% de comissão do afiliado e {cfgDe(a.origem).ads}% de anúncio (ROAS), conforme a configuração de {a.origem === "afiliado" ? "Afiliado" : a.origem === "live" ? "LIVE" : "Loja"} no topo da lista.
                                        </p>
                                        {!temMargem && !d.erro_itens && <p className="text-xs text-slate-500">Sem custo no armazém para estes SKUs: cadastre o custo (ou vincule por SKU em Anúncios) para ver a margem.</p>}
                                        <table className="w-full text-sm">
                                          <thead>
                                            <tr><th className="th">Produto</th><th className="th">SKU</th><th className="th text-right">Preço na promoção</th><th className="th text-right">Unidades</th><th className="th text-right">Limite por cliente</th><th className="th text-right">Lucro (R$)</th><th className="th text-right">Margem</th></tr>
                                          </thead>
                                          <tbody>
                                            {d.itens.slice(0, 200).map((i) => {
                                              const nome = i.nome || nomes.get(i.id) || nomes.get(i.produto_id) || "";
                                              const margem = i.margem;
                                              const lucro = i.lucro;
                                              return (
                                                <Fragment key={`${i.produto_id}-${i.id}`}>
                                                <tr className="border-t border-slate-200">
                                                  <td className="td whitespace-normal">
                                                    <div className="flex items-center gap-2">
                                                      {i.imagem ? (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={i.imagem} alt="" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded object-cover" />
                                                      ) : (
                                                        <span className="h-10 w-10 shrink-0 rounded bg-slate-100" />
                                                      )}
                                                      <span>{nome || <span className="font-mono text-xs text-slate-500">{i.nivel === "sku" ? `SKU ${i.id}` : `Produto ${i.id}`}</span>}</span>
                                                    </div>
                                                  </td>
                                                  <td className="td font-mono text-xs">{i.sku || <span className="text-slate-400">{i.id}</span>}</td>
                                                  <td className="td text-right">{i.preco != null ? brl(i.preco) : i.desconto != null ? `${i.desconto}%` : "—"}</td>
                                                  <td className="td text-right">{i.limite ?? "sem limite"}</td>
                                                  <td className="td text-right">{i.limite_por_cliente ?? "sem limite"}</td>
                                                  <td className={`td text-right ${lucro != null && lucro < 0 ? "text-red-700" : ""}`}>{lucro != null ? brl(lucro) : "—"}</td>
                                                  <td className={`td text-right font-medium ${margem != null && margem < 0 ? "text-red-700" : ""}`}>
                                                    {margem != null ? `${margem.toFixed(1).replace(".", ",")}%` : "sem custo"}
                                                    {i.calculo && (
                                                      <button type="button" className="ml-2 text-xs font-normal text-indigo-600 underline" onClick={() => setCalcAberto(calcAberto === `${a.id}-${i.id}` ? null : `${a.id}-${i.id}`)}>
                                                        {calcAberto === `${a.id}-${i.id}` ? "fechar" : "cálculo"}
                                                      </button>
                                                    )}
                                                  </td>
                                                </tr>
                                                {calcAberto === `${a.id}-${i.id}` && (() => {
                                                  const c = i.calculo;
                                                  if (!c) return null;
                                                  const pc = (v: number) => `${((v / c.preco) * 100).toFixed(1).replace(".", ",")}%`;
                                                  return (
                                                    <tr className="bg-white">
                                                      <td className="td" colSpan={7}>
                                                        <table className="ml-auto w-full max-w-xl text-xs">
                                                          <tbody>
                                                            <tr><td className="py-0.5">Preço na promoção</td><td className="py-0.5 text-right">{brl(c.preco)}</td><td className="py-0.5 text-right text-slate-400">100%</td></tr>
                                                            <tr><td className="py-0.5">− Custo do produto (armazém)</td><td className="py-0.5 text-right">{brl(c.custo)}</td><td className="py-0.5 text-right text-slate-400">{pc(c.custo)}</td></tr>
                                                            <tr><td className="py-0.5">− Taxa TikTok ({c.taxa_pct.toFixed(2).replace(".", ",")}% + {brl(c.taxa_fixa)} fixos)</td><td className="py-0.5 text-right">{brl(c.taxa_tiktok)}</td><td className="py-0.5 text-right text-slate-400">{pc(c.taxa_tiktok)}</td></tr>
                                                            {c.afiliado_pct > 0 && <tr><td className="py-0.5">− Comissão do afiliado ({c.afiliado_pct}% do preço)</td><td className="py-0.5 text-right">{brl(c.afiliado)}</td><td className="py-0.5 text-right text-slate-400">{pc(c.afiliado)}</td></tr>}
                                                            {c.ads_pct > 0 && <tr><td className="py-0.5">− Anúncio / ROAS ({c.ads_pct}% do preço)</td><td className="py-0.5 text-right">{brl(c.ads)}</td><td className="py-0.5 text-right text-slate-400">{pc(c.ads)}</td></tr>}
                                                            <tr><td className="py-0.5">− Frete pago por você</td><td className="py-0.5 text-right">{brl(c.frete)}</td><td className="py-0.5 text-right text-slate-400">{pc(c.frete)}</td></tr>
                                                            <tr><td className="py-0.5">− Impostos ({c.regime})</td><td className="py-0.5 text-right">{brl(c.impostos)}</td><td className="py-0.5 text-right text-slate-400">{pc(c.impostos)}</td></tr>
                                                            <tr className="border-t border-slate-300 font-semibold"><td className="py-1">= Lucro por unidade</td><td className="py-1 text-right">{brl(c.lucro)}</td><td className="py-1 text-right">{c.margem.toFixed(1).replace(".", ",")}%</td></tr>
                                                            <tr><td colSpan={3} className="pt-1 text-slate-500">Margem = lucro ÷ preço na promoção.</td></tr>
                                                          </tbody>
                                                        </table>
                                                      </td>
                                                    </tr>
                                                  );
                                                })()}
                                                </Fragment>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </>
                                    );
                                  })()
                                )}
                                {d.itens.length > 200 && <p className="text-xs text-slate-500">Mostrando 200 de {d.itens.length} itens.</p>}
                                {d.bruto && (
                                  <details className="text-xs text-slate-600">
                                    <summary className="cursor-pointer font-medium">Dados técnicos desta promoção</summary>
                                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(d.bruto, null, 2)}</pre>
                                  </details>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              ) : (
                <tr><td className="td text-slate-500" colSpan={colunas}>{vazio}</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
