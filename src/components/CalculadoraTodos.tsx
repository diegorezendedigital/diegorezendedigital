"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiArquivo, apiFetch, supabase } from "@/lib/supabase/client";
import MarcaMP from "@/components/MarcaMP";
import { type Product, brl, campo, num, pct } from "@/lib/types";
import type { CanalId } from "@/lib/taxas-publicas";
import { CFG_CANAL, contaCanal } from "@/lib/conta-canal";
import { medidasDoProduto, pesoCubicoKg } from "@/lib/frete-ml";
import type { LinhaPdf } from "@/lib/pdf-margens";

// Aba "Todos de uma vez": o mesmo produto no Mercado Livre, na Shopee e na TikTok Shop, com a mesma margem (o preço de cada um)
// ou com o mesmo preço (a margem de cada um), e o PDF com as fotos do anúncio. A conta de cada canal é a mesma da aba do canal.

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const arred3 = (v: number) => Math.round(v * 1000) / 1000;

type Comp = { kit_id: string; component_id: string; quantity: number };

// Ajustes de cada canal: os mesmos campos da aba do canal, com os mesmos valores de partida
type Ajuste = {
  usarAds: boolean;
  roas: string;
  acos: string; // % do preço que vai para os ads (ACOS = 100 / ROAS)
  afiliado: string;
  freteGratis: string;
  cpf: boolean;
  comissao: string;
  freteRapido: boolean;
  freteManual: boolean;
  frete: string;
};
const PADRAO: Record<CanalId, Ajuste> = {
  mercado_livre: { usarAds: false, roas: "10", acos: "10", afiliado: "0", freteGratis: "0", cpf: false, comissao: "", freteRapido: false, freteManual: false, frete: "0" },
  shopee: { usarAds: true, roas: "10", acos: "10", afiliado: "0", freteGratis: "0", cpf: false, comissao: "", freteRapido: false, freteManual: false, frete: "0" },
  tiktok_shop: { usarAds: false, roas: "10", acos: "10", afiliado: "8", freteGratis: "6", cpf: false, comissao: "", freteRapido: false, freteManual: false, frete: "0" },
};
const ORDEM: CanalId[] = ["mercado_livre", "shopee", "tiktok_shop"];
const NOME: Record<CanalId, string> = { mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok_shop: "TikTok Shop" };
const copiaPadrao = (): Record<CanalId, Ajuste> => ({ mercado_livre: { ...PADRAO.mercado_livre }, shopee: { ...PADRAO.shopee }, tiktok_shop: { ...PADRAO.tiktok_shop } });

// Configuração salva no produto pela aba do canal → ajustes desta aba
function ajusteSalvo(id: CanalId, cfg: Record<string, unknown> | null): Ajuste {
  const p = PADRAO[id];
  if (!cfg) return { ...p };
  const c = CFG_CANAL[id];
  const txt = (v: unknown, d: string) => (v == null || v === "" ? d : String(v));
  const usarAds = cfg.usarAds === true || (cfg.usarAds === undefined && c.adsSempreAberto);
  return {
    usarAds,
    roas: txt(cfg.roas, "10"),
    acos: txt(cfg.acos, "10"),
    afiliado: c.afiliadoSeparado || usarAds ? txt(cfg.afiliado, c.afiliadoSeparado ? "0" : "2") : txt(cfg.afiliadoSemAds, "8"),
    freteGratis: txt(cfg.freteGratis, p.freteGratis),
    cpf: cfg.cpf === true,
    comissao: txt(cfg.comissao, ""),
    freteRapido: cfg.freteRapido === true,
    freteManual: cfg.freteManual === true,
    frete: txt(cfg.frete, "0"),
  };
}

type Linha = LinhaPdf & { id: CanalId };

// Foto (arquivo do computador ou baixada do anúncio) → JPEG de até 1000 px, que o PDF aceita
async function paraJpeg(b: Blob, max = 1000): Promise<string> {
  const url = URL.createObjectURL(b);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => erro(new Error("imagem"));
      i.src = url;
    });
    const esc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const w = Math.max(1, Math.round(img.naturalWidth * esc));
    const h = Math.max(1, Math.round(img.naturalHeight * esc));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MAX_FOTOS = 4;

export default function CalculadoraTodos() {
  const [produtos, setProdutos] = useState<Product[]>([]);
  const [componentes, setComponentes] = useState<Comp[]>([]);
  const [carregando, setCarregando] = useState(true);

  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState(false);
  const [produto, setProduto] = useState<Product | null>(null);

  const [nome, setNome] = useState("");
  const [sku, setSku] = useState("");
  const [custo, setCusto] = useState("");
  const [imposto, setImposto] = useState("10");
  const [extra, setExtra] = useState("0");
  const [peso, setPeso] = useState("");
  const [comp, setComp] = useState("");
  const [larg, setLarg] = useState("");
  const [alt, setAlt] = useState("");

  const [modo, setModo] = useState<"margem" | "preco">("margem");
  const [margem, setMargem] = useState("15");
  const [preco, setPreco] = useState("");

  const [ajustes, setAjustes] = useState<Record<CanalId, Ajuste>>(copiaPadrao);
  const [foraDoPdf, setForaDoPdf] = useState<Record<string, boolean>>({});

  const [empresa, setEmpresa] = useState("");
  const [link, setLink] = useState("");
  const [fotos, setFotos] = useState<string[]>([]);
  const [buscandoFotos, setBuscandoFotos] = useState(false);
  const [avisoFotos, setAvisoFotos] = useState<{ ok: boolean; texto: string } | null>(null);
  const [gerando, setGerando] = useState(false);
  const [erroPdf, setErroPdf] = useState("");
  const arquivoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const todos: Product[] = [];
      for (let i = 0; ; i += 1000) {
        const r = await supabase.from("products").select("*").order("name").order("id").range(i, i + 999);
        const lote = (r.data ?? []) as Product[];
        todos.push(...lote);
        if (lote.length < 1000) break;
      }
      const [c, e] = await Promise.all([
        supabase.from("product_components").select("kit_id, component_id, quantity"),
        supabase.from("companies").select("name, is_default"),
      ]);
      setProdutos(todos);
      setComponentes((c.data ?? []) as Comp[]);
      const emps = (e.data ?? []) as { name: string | null; is_default: boolean | null }[];
      const padrao = emps.find((x) => x.is_default) ?? emps[0];
      if (padrao?.name) setEmpresa(padrao.name);
      setCarregando(false);
    })();
  }, []);

  const porId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos]);
  // Custo por unidade; o kit soma as peças
  function custoDe(p: Product): number {
    if (p.tipo === "kit") return componentes.filter((c) => c.kit_id === p.id).reduce((t, c) => t + c.quantity * Number(porId.get(c.component_id)?.cost_price ?? 0), 0);
    return Number(p.cost_price ?? 0);
  }

  const achados = useMemo(() => {
    const termos = semAcento(busca).split(/\s+/).filter(Boolean);
    if (termos.length === 0) return [];
    return produtos.filter((p) => termos.every((t) => semAcento(`${p.name} ${p.sku ?? ""} ${p.ean ?? ""}`).includes(t)));
  }, [busca, produtos]);
  const sugestoes = achados.slice(0, 100);

  // Produto do armazém: custo, peso, medidas e o que já foi salvo na aba de cada canal
  function escolher(p: Product) {
    setProduto(p);
    setBusca(p.name);
    setAberta(false);
    setNome(p.name);
    setSku(p.sku ?? "");
    setCusto(campo(Math.round(custoDe(p) * 100) / 100));
    const med = medidasDoProduto(p);
    setPeso(med.pesoKg > 0 ? campo(med.pesoKg) : "");
    setComp(med.comprimentoCm > 0 ? campo(med.comprimentoCm) : "");
    setLarg(med.larguraCm > 0 ? campo(med.larguraCm) : "");
    setAlt(med.alturaCm > 0 ? campo(med.alturaCm) : "");
    const reg = p as unknown as Record<string, unknown>;
    const novo = copiaPadrao();
    let impostoSalvo: string | null = null;
    let extraSalvo: string | null = null;
    ORDEM.forEach((id) => {
      const cfg = (reg[CFG_CANAL[id].configKey] ?? null) as Record<string, unknown> | null;
      novo[id] = ajusteSalvo(id, cfg);
      if (cfg && impostoSalvo == null && cfg.imposto != null && cfg.imposto !== "") impostoSalvo = String(cfg.imposto);
      if (cfg && extraSalvo == null && cfg.extra != null && cfg.extra !== "") extraSalvo = String(cfg.extra);
    });
    setAjustes(novo);
    if (impostoSalvo != null) setImposto(impostoSalvo);
    if (extraSalvo != null) setExtra(extraSalvo);
    if (Number(p.sale_price) > 0) setPreco(campo(Number(p.sale_price)));
  }

  function limpar() {
    setProduto(null);
    setBusca("");
  }

  function mudarAjuste(id: CanalId, campoAj: keyof Ajuste, v: string | boolean) {
    setAjustes((a) => ({ ...a, [id]: { ...a[id], [campoAj]: v } }));
  }
  // ROAS e ACOS andam juntos (ACOS = 100 / ROAS), como na aba de cada canal
  function mudarRoas(id: CanalId, v: string) {
    const r = num(v);
    setAjustes((a) => ({ ...a, [id]: { ...a[id], roas: v, acos: r > 0 ? campo(Math.round((100 / r) * 100) / 100) : "" } }));
  }
  function mudarAcos(id: CanalId, v: string) {
    const x = num(v);
    setAjustes((a) => ({ ...a, [id]: { ...a[id], acos: v, roas: x > 0 ? campo(Math.round((100 / x) * 100) / 100) : "" } }));
  }

  const pesoN = num(peso);
  const cubico = pesoCubicoKg({ comprimentoCm: num(comp), larguraCm: num(larg), alturaCm: num(alt) });
  const pesoConta = pesoN > 0 ? Math.max(pesoN, cubico) : 0;
  const custoN = num(custo);
  const impostoN = num(imposto);
  const extraN = num(extra);
  const margemN = num(margem);
  const precoN = num(preco);
  const pronto = modo === "margem" ? custoN > 0 : precoN > 0;

  const linhas: Linha[] = useMemo(() => {
    if (!pronto) return [];
    const out: Linha[] = [];
    const custoTotal = custoN + extraN;
    for (const id of ORDEM) {
      const a = ajustes[id];
      const c = CFG_CANAL[id];
      const conta = contaCanal(id, {
        custo: custoN,
        imposto: impostoN,
        extra: extraN,
        comissao: c.comissaoEditavel && a.comissao.trim() ? num(a.comissao) : null,
        cpf: a.cpf,
        freteGratisPct: num(a.freteGratis),
        afiliadoPct: num(a.afiliado),
        adsPct: a.usarAds ? num(a.acos) : 0,
        freteManual: a.freteManual,
        freteDigitado: num(a.frete),
        freteRapido: a.freteRapido,
        pesoContaKg: pesoConta,
      });
      const notas: string[] = [];
      if (id === "mercado_livre") {
        notas.push(a.comissao.trim() ? `comissão de ${pct(num(a.comissao))}` : "anúncio Clássico, comissão de 14%");
        if (a.freteManual) notas.push(`envio digitado: ${brl(num(a.frete))}`);
        else if (pesoConta > 0) notas.push(`envio pela tabela do Mercado Livre (${campo(arred3(pesoConta))} kg${cubico > pesoN ? ", peso cúbico" : ""}${a.freteRapido ? ", frete grátis rápido" : ""})`);
        else notas.push("sem o peso, o custo de envio não entrou");
      }
      if (id === "shopee" && a.cpf) notas.push("vendedor CPF, R$ 3 a mais por item");
      if (id === "tiktok_shop" && num(a.freteGratis) > 0) notas.push(`programa de frete grátis de ${pct(num(a.freteGratis))}`);
      if (num(a.afiliado) > 0) notas.push(`afiliado de ${pct(num(a.afiliado))}`);
      if (a.usarAds && num(a.acos) > 0) notas.push(`ads com ROAS ${a.roas || "-"} (ACOS de ${pct(num(a.acos))})`);
      const nota = notas.length ? `${notas.join("; ").charAt(0).toUpperCase()}${notas.join("; ").slice(1)}.` : "";
      const alvo = modo === "margem" ? conta.precoMinimo(margemN) : precoN;
      const p = alvo != null && alvo > 0 ? Math.ceil(alvo * 100) / 100 : null;
      const base = { id, nome: conta.canal.nome, cor: conta.canal.cor, custo: custoTotal, nota };
      if (p == null) {
        out.push({ ...base, preco: null, comissaoTarifa: 0, envio: null, afiliado: 0, ads: 0, imposto: 0, sobra: 0, margem: 0 });
        continue;
      }
      const t = conta.taxas(p);
      const env = conta.envio(p);
      const r = conta.resultado(p);
      out.push({
        ...base,
        preco: p,
        comissaoTarifa: (p * t.com) / 100 + (t.metade ? p / 2 : t.fixa) + (c.freteGratis ? (p * num(a.freteGratis)) / 100 : 0),
        envio: env ? (env.metade ? p / 2 : env.valor) : null,
        afiliado: (p * num(a.afiliado)) / 100,
        ads: a.usarAds ? (p * num(a.acos)) / 100 : 0,
        imposto: r.impostos,
        sobra: r.lucro,
        margem: r.margem,
      });
    }
    return out;
  }, [pronto, modo, custoN, extraN, impostoN, margemN, precoN, pesoConta, pesoN, cubico, ajustes]);

  // Destaque: com a mesma margem, o menor preço; com o mesmo preço, a maior margem
  const validas = linhas.filter((l) => l.preco != null);
  const destaque =
    validas.length > 1
      ? modo === "margem"
        ? validas.reduce((a, b) => ((b.preco ?? 0) < (a.preco ?? 0) ? b : a)).id
        : validas.reduce((a, b) => (b.margem > a.margem ? b : a)).id
      : "";
  const noPdf = linhas.filter((l) => !foraDoPdf[l.id]);

  async function buscarFotos() {
    if (!link.trim()) return;
    setBuscandoFotos(true);
    setAvisoFotos(null);
    try {
      const r = await apiFetch<{ titulo: string; fotos: string[]; origem: string }>("/api/calculadora/fotos", { method: "POST", body: JSON.stringify({ url: link.trim() }) });
      const vagas = MAX_FOTOS - fotos.length;
      const novas: string[] = [];
      for (const u of r.fotos) {
        if (novas.length >= vagas) break;
        try {
          const b = await apiArquivo("/api/calculadora/foto", { method: "POST", body: JSON.stringify({ url: u }) });
          novas.push(await paraJpeg(b));
        } catch {
          // pula a foto que não baixou
        }
      }
      if (!novas.length) throw new Error("As fotos deste anúncio não puderam ser baixadas. Envie as fotos do computador.");
      setFotos((f) => [...f, ...novas].slice(0, MAX_FOTOS));
      if (!nome.trim() && r.titulo) setNome(r.titulo);
      setAvisoFotos({ ok: true, texto: `${novas.length} ${novas.length === 1 ? "foto adicionada" : "fotos adicionadas"} (${r.origem}).` });
    } catch (e) {
      setAvisoFotos({ ok: false, texto: e instanceof Error ? e.message : "Não deu para buscar as fotos agora." });
    } finally {
      setBuscandoFotos(false);
    }
  }

  async function enviarFotos(lista: FileList | null) {
    if (!lista) return;
    const vagas = MAX_FOTOS - fotos.length;
    const novas: string[] = [];
    for (const f of Array.from(lista)) {
      if (novas.length >= vagas) break;
      if (!f.type.startsWith("image/")) continue;
      try {
        novas.push(await paraJpeg(f));
      } catch {
        // arquivo que não abre como imagem fica de fora
      }
    }
    setFotos((x) => [...x, ...novas].slice(0, MAX_FOTOS));
    setAvisoFotos(novas.length ? { ok: true, texto: `${novas.length} ${novas.length === 1 ? "foto adicionada" : "fotos adicionadas"}.` } : { ok: false, texto: "Escolha arquivos de imagem (JPG, PNG ou WebP)." });
    if (arquivoRef.current) arquivoRef.current.value = "";
  }

  async function exportar() {
    setGerando(true);
    setErroPdf("");
    try {
      if (!noPdf.length) throw new Error("Marque pelo menos um marketplace para o PDF.");
      const { pdfMargens } = await import("@/lib/pdf-margens");
      const resumo = [
        `Custo ${brl(custoN)}`,
        `Imposto ${pct(impostoN)}`,
        extraN > 0 ? `Custo extra ${brl(extraN)}` : "",
        pesoN > 0 ? `Peso ${campo(arred3(pesoN))} kg${cubico > pesoN ? ` (cúbico ${campo(arred3(cubico))} kg)` : ""}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const buf = await pdfMargens({
        empresa,
        produto: nome.trim() || "Produto",
        sku: sku.trim(),
        resumo,
        meta: modo === "margem" ? `Mesma margem em todos: ${pct(margemN)}` : `Mesmo preço em todos: ${brl(precoN)}`,
        linhas: noPdf,
        fotos,
        geradoEm: new Date(),
      });
      const url = URL.createObjectURL(new Blob([buf], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      const base = semAcento(nome).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      a.download = `margem-por-marketplace${base ? `-${base}` : ""}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setErroPdf(e instanceof Error ? e.message : "Não deu para gerar o PDF agora.");
    } finally {
      setGerando(false);
    }
  }

  if (carregando) return <p className="text-sm text-slate-500">Carregando seus produtos…</p>;

  const campoNum = (rotulo: string, valor: string, mudar: (v: string) => void, dica?: string) => (
    <div>
      <label className="label">{rotulo}</label>
      <input className="input" inputMode="decimal" value={valor} onChange={(e) => mudar(e.target.value)} placeholder={dica} />
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Produto */}
      <section className="card space-y-4" aria-labelledby="todos-produto">
        <h2 id="todos-produto" className="font-semibold text-slate-900">
          Produto
        </h2>
        <div className="relative">
          <label className="label">Buscar no armazém pelo nome, SKU ou EAN (opcional)</label>
          <div className="flex gap-2">
            <input
              className="input"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setAberta(true);
                if (produto) setProduto(null);
              }}
              onFocus={() => setAberta(true)}
              onBlur={() => setTimeout(() => setAberta(false), 150)}
              placeholder={produtos.length ? "Digite para buscar…" : "Nenhum produto cadastrado ainda"}
            />
            {(produto || busca) && (
              <button type="button" className="btn-ghost" onClick={limpar}>
                Limpar
              </button>
            )}
          </div>
          {aberta && sugestoes.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl" role="listbox">
              {sugestoes.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => escolher(p)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{p.name}</span>
                      <span className="block text-xs text-slate-500">
                        {p.sku ? `SKU ${p.sku}` : "sem SKU"}
                        {p.tipo === "kit" ? " · kit" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-slate-600">custo {brl(custoDe(p))}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
          <div>
            <label className="label">Nome do produto (sai no PDF)</label>
            <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="ex.: Camiseta polo masculina" />
          </div>
          <div>
            <label className="label">SKU</label>
            <input className="input" value={sku} onChange={(e) => setSku(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {campoNum("Custo do produto (R$)", custo, setCusto, "ex.: 40,00")}
          {campoNum("Imposto sobre a venda (%)", imposto, setImposto)}
          {campoNum("Custo extra por venda (R$)", extra, setExtra)}
        </div>
        <div>
          <p className="label">Peso e medidas da embalagem (para o custo de envio do Mercado Livre)</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {campoNum("Peso (kg)", peso, setPeso, "ex.: 0,5")}
            {campoNum("Comprimento (cm)", comp, setComp)}
            {campoNum("Largura (cm)", larg, setLarg)}
            {campoNum("Altura (cm)", alt, setAlt)}
          </div>
          {pesoN > 0 && cubico > 0 && (
            <p className="mt-1.5 text-xs text-slate-500">
              Peso cúbico {campo(arred3(cubico))} kg. O Mercado Livre considera o maior: {campo(arred3(pesoConta))} kg{cubico > pesoN ? " (o cúbico)" : " (o real)"}.
            </p>
          )}
        </div>
      </section>

      {/* Meta */}
      <section className="card space-y-3" aria-labelledby="todos-meta">
        <h2 id="todos-meta" className="font-semibold text-slate-900">
          Como calcular
        </h2>
        <div className="inline-flex rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Como calcular">
          {(
            [
              ["margem", "Mesma margem em todos"],
              ["preco", "Mesmo preço em todos"],
            ] as const
          ).map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={modo === id}
              onClick={() => setModo(id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${modo === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="max-w-xs">
          {modo === "margem" ? campoNum("Margem desejada (%)", margem, setMargem) : campoNum("Preço de venda (R$)", preco, setPreco, "ex.: 59,90")}
        </div>
        <p className="text-xs text-slate-500">
          {modo === "margem" ? "Cada marketplace mostra o menor preço que deixa essa margem." : "Cada marketplace mostra quanto sobra e a margem com esse preço."}
        </p>
      </section>

      {/* Ads e afiliado */}
      <section className="card" aria-labelledby="todos-ads">
        <h2 id="todos-ads" className="font-semibold text-slate-900">
          Ads e afiliado
        </h2>
        <p className="mb-3 mt-0.5 text-xs text-slate-500">ROAS e ACOS andam juntos (ACOS = 100 ÷ ROAS). O afiliado é a % do preço paga ao criador.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-3 text-left font-medium">Marketplace</th>
                <th className="px-2 py-2 text-left font-medium">Ads</th>
                <th className="px-2 py-2 text-left font-medium">ROAS</th>
                <th className="px-2 py-2 text-left font-medium">ACOS (%)</th>
                <th className="py-2 pl-2 text-left font-medium">Afiliado (%)</th>
              </tr>
            </thead>
            <tbody>
              {ORDEM.map((id) => {
                const a = ajustes[id];
                return (
                  <tr key={id} className="border-b border-slate-100">
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-2 font-medium text-slate-900">
                        <MarcaMP mp={id} tamanho={18} />
                        {NOME[id]}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" className="h-4 w-4 accent-slate-800" checked={a.usarAds} onChange={(e) => mudarAjuste(id, "usarAds", e.target.checked)} />
                        {a.usarAds ? "Com ads" : "Sem ads"}
                      </label>
                    </td>
                    <td className="px-2 py-2">
                      <input className="input w-24 disabled:opacity-50" inputMode="decimal" value={a.roas} disabled={!a.usarAds} onChange={(e) => mudarRoas(id, e.target.value)} aria-label={`ROAS no ${NOME[id]}`} />
                    </td>
                    <td className="px-2 py-2">
                      <input className="input w-24 disabled:opacity-50" inputMode="decimal" value={a.acos} disabled={!a.usarAds} onChange={(e) => mudarAcos(id, e.target.value)} aria-label={`ACOS no ${NOME[id]}`} />
                    </td>
                    <td className="py-2 pl-2">
                      <input className="input w-24" inputMode="decimal" value={a.afiliado} onChange={(e) => mudarAjuste(id, "afiliado", e.target.value)} aria-label={`Afiliado no ${NOME[id]}`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Resultado */}
      <section className="card" aria-labelledby="todos-resultado">
        <h2 id="todos-resultado" className="mb-3 font-semibold text-slate-900">
          Resultado por marketplace
        </h2>
        {!pronto ? (
          <p className="text-sm text-slate-500">{modo === "margem" ? "Informe o custo do produto para calcular." : "Informe o preço de venda para calcular."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="w-10 py-2 pr-2 text-left font-medium">PDF</th>
                  <th className="py-2 pr-3 text-left font-medium">Marketplace</th>
                  <th className="px-2 py-2 text-right font-medium">Preço</th>
                  <th className="px-2 py-2 text-right font-medium">Comissão e tarifas</th>
                  <th className="px-2 py-2 text-right font-medium">Envio</th>
                  <th className="px-2 py-2 text-right font-medium">Afiliado</th>
                  <th className="px-2 py-2 text-right font-medium">Ads</th>
                  <th className="px-2 py-2 text-right font-medium">Imposto</th>
                  <th className="px-2 py-2 text-right font-medium">Custo</th>
                  <th className="px-2 py-2 text-right font-medium">Sobra</th>
                  <th className="py-2 pl-2 text-right font-medium">Margem</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.id} className={`border-b border-slate-100 align-top ${foraDoPdf[l.id] ? "opacity-50" : ""}`}>
                    <td className="py-3 pr-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-slate-800"
                        checked={!foraDoPdf[l.id]}
                        onChange={(e) => setForaDoPdf((f) => ({ ...f, [l.id]: !e.target.checked }))}
                        aria-label={`Incluir ${l.nome} no PDF`}
                      />
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <MarcaMP mp={l.id} tamanho={18} />
                        <span className="font-medium text-slate-900">{l.nome}</span>
                        {l.id === destaque && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">{modo === "margem" ? "menor preço" : "maior margem"}</span>
                        )}
                      </div>
                      {l.nota && <p className="mt-1 max-w-[18rem] text-xs leading-snug text-slate-500">{l.nota}</p>}
                    </td>
                    {l.preco == null ? (
                      <td colSpan={9} className="px-2 py-3 text-sm text-red-700">
                        Não chega na margem com essas tarifas.
                      </td>
                    ) : (
                      <>
                        <td className="px-2 py-3 text-right font-semibold tabular-nums text-slate-900">{brl(l.preco)}</td>
                        <td className="px-2 py-3 text-right tabular-nums text-slate-700">{brl(l.comissaoTarifa)}</td>
                        <td className="px-2 py-3 text-right tabular-nums text-slate-700">{l.envio == null ? "—" : brl(l.envio)}</td>
                        <td className="px-2 py-3 text-right tabular-nums text-slate-700">{l.afiliado > 0.004 ? brl(l.afiliado) : "—"}</td>
                        <td className="px-2 py-3 text-right tabular-nums text-slate-700">{l.ads > 0.004 ? brl(l.ads) : "—"}</td>
                        <td className="px-2 py-3 text-right tabular-nums text-slate-700">{brl(l.imposto)}</td>
                        <td className="px-2 py-3 text-right tabular-nums text-slate-700">{brl(l.custo)}</td>
                        <td className={`px-2 py-3 text-right font-semibold tabular-nums ${l.sobra < 0 ? "text-red-700" : "text-slate-900"}`}>{brl(l.sobra)}</td>
                        <td className={`py-3 pl-2 text-right font-semibold tabular-nums ${l.sobra < 0 ? "text-red-700" : "text-emerald-700"}`}>{pct(l.margem)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Ajustes de cada marketplace */}
      <details className="card group">
        <summary className="cursor-pointer select-none font-semibold text-slate-900">Comissão, envio e tarifas de cada marketplace</summary>
        <p className="mt-1 text-xs text-slate-500">Começam com os valores da aba de cada marketplace (ou com o que foi salvo no produto).</p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="flex items-center gap-2 px-1 text-sm font-medium text-slate-800">
              <MarcaMP mp="mercado_livre" tamanho={16} /> Mercado Livre
            </legend>
            {campoNum("Comissão (%)", ajustes.mercado_livre.comissao, (v) => mudarAjuste("mercado_livre", "comissao", v), "14 (Clássico)")}
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-slate-800" checked={ajustes.mercado_livre.freteRapido} onChange={(e) => mudarAjuste("mercado_livre", "freteRapido", e.target.checked)} />
              Frete grátis rápido
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-slate-800" checked={ajustes.mercado_livre.freteManual} onChange={(e) => mudarAjuste("mercado_livre", "freteManual", e.target.checked)} />
              Digitar o valor do envio
            </label>
            {ajustes.mercado_livre.freteManual && campoNum("Envio (R$)", ajustes.mercado_livre.frete, (v) => mudarAjuste("mercado_livre", "frete", v))}
          </fieldset>
          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="flex items-center gap-2 px-1 text-sm font-medium text-slate-800">
              <MarcaMP mp="shopee" tamanho={16} /> Shopee
            </legend>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-slate-800" checked={ajustes.shopee.cpf} onChange={(e) => mudarAjuste("shopee", "cpf", e.target.checked)} />
              Vendedor CPF (R$ 3 a mais por item)
            </label>
          </fieldset>
          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="flex items-center gap-2 px-1 text-sm font-medium text-slate-800">
              <MarcaMP mp="tiktok_shop" tamanho={16} /> TikTok Shop
            </legend>
            {campoNum("Programa de frete grátis (%)", ajustes.tiktok_shop.freteGratis, (v) => mudarAjuste("tiktok_shop", "freteGratis", v))}
          </fieldset>
        </div>
      </details>

      {/* Exportar */}
      <section className="card space-y-4" aria-labelledby="todos-pdf">
        <h2 id="todos-pdf" className="font-semibold text-slate-900">
          Exportar PDF
        </h2>
        <div className="max-w-md">
          <label className="label">Nome no topo do PDF</label>
          <input className="input" value={empresa} onChange={(e) => setEmpresa(e.target.value)} placeholder="ex.: nome da sua empresa" />
        </div>
        <div>
          <label className="label" htmlFor="todos-link">
            Fotos do anúncio (até {MAX_FOTOS})
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="todos-link"
              className="input min-w-[16rem] flex-1"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") buscarFotos();
              }}
              placeholder="Cole o link do anúncio (Mercado Livre, Shopee ou TikTok Shop)"
              inputMode="url"
            />
            <button type="button" className="btn" onClick={buscarFotos} disabled={buscandoFotos || !link.trim() || fotos.length >= MAX_FOTOS}>
              {buscandoFotos ? "Buscando…" : "Buscar fotos"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => arquivoRef.current?.click()} disabled={fotos.length >= MAX_FOTOS}>
              Enviar do computador
            </button>
            <input ref={arquivoRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => enviarFotos(e.target.files)} />
          </div>
          {avisoFotos && (
            <p role={avisoFotos.ok ? "status" : "alert"} className={`mt-1.5 text-xs ${avisoFotos.ok ? "text-slate-600" : "text-amber-800"}`}>
              {avisoFotos.texto}
            </p>
          )}
          {fotos.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-3">
              {fotos.map((f, i) => (
                <li key={i} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f} alt={`Foto ${i + 1} do produto`} className="h-24 w-24 rounded-lg border border-slate-200 bg-white object-contain" />
                  <button
                    type="button"
                    onClick={() => setFotos((x) => x.filter((_, k) => k !== i))}
                    className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm hover:text-slate-900"
                    aria-label={`Tirar a foto ${i + 1}`}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn" onClick={exportar} disabled={gerando || !pronto || noPdf.length === 0}>
            {gerando ? "Gerando…" : "Exportar PDF"}
          </button>
          <span className="text-xs text-slate-500">
            {pronto ? `${noPdf.length} ${noPdf.length === 1 ? "marketplace" : "marketplaces"} no PDF` : "Calcule primeiro para exportar."}
          </span>
          {erroPdf && (
            <span role="alert" className="text-xs text-red-700">
              {erroPdf}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
