"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { converterZpl, lerArquivos, type Conversao, type EntradaZpl } from "@/lib/zpl/converter";
import { volumeMagalu100x150 } from "@/lib/zpl/magalu-volume";
import { ehTamanhoPadrao, type FormatoPdf } from "@/lib/zpl/pdf";

type Fonte = { tipo: "arquivos"; entradas: EntradaZpl[] } | { tipo: "texto"; texto: string };

const TAMANHO_MAX = 40 * 1024 * 1024;
const PREVIAS_VISIVEIS = 12;

const EXEMPLO = `^XA
^PW800
^LL1200
^CI28
^FO20,20^GB760,1160,4^FS
^FO40,40^A0N,60,60^FDEtiqueta de exemplo^FS
^FO40,120^GB720,4,4^FS
^FO40,140^A0N,36,36^FH\\^FDDestinat\\C3\\A1rio:^FS
^FO40,190^A0N,44,44^FH\\^FDJo\\C3\\A3o da Silva^FS
^FO40,250^A0N,36,36^FB720,4,6,L,0^FH\\^FDRua das Flores, 1234 - Apto 56\\&Bairro Jardim Primavera\\&S\\C3\\A3o Paulo - SP  CEP 01234-567^FS
^FO40,420^GB720,4,4^FS
^FO60,450^BQN,2,8^FDQA,exemplo-0001^FS
^FO400,450^A0N,34,34^FDPedido: 2000001234567^FS
^FO40,860^GB720,4,4^FS
^BY3,3,160
^FO80,900^BCN,160,Y,N,N,A^FD43887126055^FS
^FO40,1100^GB720,60,60,B^FS
^FO60,1108^FR^A0N,44,44^FDVolume 1/3^FS
^XZ
`;

const FORMATOS: { id: FormatoPdf; titulo: string; detalhe: string; arquivo: string }[] = [
  {
    id: "100x150",
    titulo: "ZPL para etiqueta PDF 100x150 mm",
    detalhe: "Uma etiqueta por página, no tamanho da etiqueta térmica. Para a impressora térmica.",
    arquivo: "etiquetas-100x150.pdf",
  },
  {
    id: "a4",
    titulo: "ZPL para etiqueta PDF A4 dividida por cada etiqueta com 100x150",
    detalhe: "Folha A4 dividida em 4 partes, com uma etiqueta em cada. Para a impressora comum: imprima e recorte.",
    arquivo: "etiquetas-a4.pdf",
  },
];

/** Desenho pequeno de como a página do PDF fica. */
function MiniPagina({ formato }: { formato: FormatoPdf }) {
  return (
    <svg viewBox="0 0 44 60" className="h-16 w-12 shrink-0 text-ink" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      {formato === "100x150" ? (
        <>
          <rect x="7" y="4" width="30" height="52" rx="2" fill="#fff" />
          <rect x="11" y="9" width="10" height="10" strokeWidth="1" />
          <path d="M11 26h22M11 31h22M11 36h14" strokeWidth="1" />
          <path d="M11 45v6M14 45v6M16 45v6M20 45v6M23 45v6M27 45v6M30 45v6" strokeWidth="1" />
        </>
      ) : (
        <>
          <rect x="4" y="4.5" width="36" height="51" rx="1.5" fill="#fff" />
          <path d="M22 4.5v51M4 30h36" strokeDasharray="2 2" strokeWidth="1" />
          {[
            [7, 8],
            [25, 8],
            [7, 34],
            [25, 34],
          ].map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="12" height="18" rx="1" strokeWidth="1" />
          ))}
        </>
      )}
    </svg>
  );
}

// alturaSemLLmm: altura das etiquetas cujo ZPL não traz ^LL (a de volume da Magalu tem só a largura)
// semGirar: a etiqueta deitada não é girada; no 100 × 150 ela fica no alto da página
// volumeMagalu: no 100 × 150 a etiqueta de volume da Magalu é montada em pé, do tamanho exato da página
export default function ConversorZpl({
  alturaSemLLmm,
  semGirar,
  volumeMagalu,
}: { alturaSemLLmm?: number; semGirar?: boolean; volumeMagalu?: boolean } = {}) {
  const [fonte, setFonte] = useState<Fonte | null>(null);
  const [texto, setTexto] = useState("");
  const [formato, setFormato] = useState<FormatoPdf>("100x150");
  const [repetir, setRepetir] = useState(true);
  const [dpmm, setDpmm] = useState(0);
  const [status, setStatus] = useState<"parado" | "convertendo" | "pronto" | "erro">("parado");
  const [progresso, setProgresso] = useState({ feitas: 0, total: 0 });
  const [resultado, setResultado] = useState<{ conv: Conversao; pdfUrl: string; formato: FormatoPdf } | null>(null);
  const [mensagem, setMensagem] = useState("");
  const [ignorados, setIgnorados] = useState<string[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const rodada = useRef(0);
  const urls = useRef<string[]>([]);
  const rolar = useRef(false);
  const secaoResultado = useRef<HTMLElement | null>(null);

  const liberar = useCallback(() => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
  }, []);

  useEffect(() => () => liberar(), [liberar]);

  // O link da página inicial pode abrir já no formato A4 (?formato=a4)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("formato") === "a4") setFormato("a4");
  }, []);

  useEffect(() => {
    if (!fonte) return;
    const id = ++rodada.current;
    const lidas: EntradaZpl[] = fonte.tipo === "arquivos" ? fonte.entradas : [{ nome: "texto colado", texto: fonte.texto }];
    const entradas = volumeMagalu && formato === "100x150" ? lidas.map((e) => ({ nome: e.nome, texto: volumeMagalu100x150(e.texto).texto })) : lidas;
    setStatus("convertendo");
    setMensagem("");
    setProgresso({ feitas: 0, total: 0 });
    converterZpl(entradas, { formato, dpmm, repetir, alturaSemLLmm, semGirar }, (feitas, total) => {
      if (id === rodada.current) setProgresso({ feitas, total });
    })
      .then((conv) => {
        if (id !== rodada.current) {
          conv.previas.forEach((p) => p.url && URL.revokeObjectURL(p.url));
          return;
        }
        liberar();
        const pdfUrl = URL.createObjectURL(conv.pdf);
        urls.current = [pdfUrl, ...conv.previas.map((p) => p.url).filter(Boolean)];
        setResultado({ conv, pdfUrl, formato });
        setStatus("pronto");
        if (rolar.current) {
          rolar.current = false;
          setTimeout(() => {
            const reduzir = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            secaoResultado.current?.scrollIntoView({ behavior: reduzir ? "auto" : "smooth", block: "nearest" });
          }, 60);
        }
      })
      .catch((e) => {
        if (id !== rodada.current) return;
        liberar();
        setResultado(null);
        setStatus("erro");
        setMensagem(e instanceof Error ? e.message : "Não foi possível converter esta etiqueta.");
      });
  }, [fonte, formato, dpmm, repetir, liberar]);

  const receberArquivos = async (lista: FileList | File[]) => {
    const arquivos = Array.from(lista);
    if (!arquivos.length) return;
    if (arquivos.some((a) => a.size > TAMANHO_MAX)) {
      liberar();
      setResultado(null);
      setStatus("erro");
      setMensagem("Esse arquivo é grande demais (limite de 40 MB). Separe em arquivos menores.");
      return;
    }
    try {
      const r = await lerArquivos(arquivos);
      setIgnorados(r.ignorados);
      if (!r.entradas.length) {
        liberar();
        setResultado(null);
        setStatus("erro");
        setMensagem("Não encontrei etiquetas ZPL nesse arquivo. O texto precisa ter comandos como ^XA e ^XZ.");
        return;
      }
      rolar.current = true;
      setFonte({ tipo: "arquivos", entradas: r.entradas });
    } catch {
      liberar();
      setResultado(null);
      setStatus("erro");
      setMensagem("Não consegui ler o arquivo. Tente de novo ou cole o texto do ZPL.");
    }
  };

  const conv = resultado?.conv;
  const ocupado = status === "convertendo";

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-1 font-display text-xl font-medium">Formato do PDF</legend>
        <p className="mb-4 flex flex-wrap items-center gap-x-2 text-sm text-ink/60">
          <span className="font-medium text-ink">Mercado Livre</span>
          <svg viewBox="0 0 8 12" className="h-3 w-2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1.5 1.5L6 6l-4.5 4.5" />
          </svg>
          <span className="font-medium text-ink">Etiqueta volume</span>
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {FORMATOS.map((f) => {
            const ativo = f.id === formato;
            return (
              <label key={f.id} className="relative block cursor-pointer">
                <input
                  type="radio"
                  name="formato-pdf"
                  value={f.id}
                  checked={ativo}
                  onChange={() => setFormato(f.id)}
                  className="peer sr-only"
                />
                <span
                  className={`flex h-full items-start gap-4 rounded-2xl border p-4 pr-11 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold ${
                    ativo ? "border-ink bg-white shadow-sm ring-1 ring-ink" : "border-line bg-white/60 hover:border-ink/40"
                  }`}
                >
                  <MiniPagina formato={f.id} />
                  <span className="block">
                    <span className="block font-medium leading-snug">{f.titulo}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-ink/60">{f.detalhe}</span>
                  </span>
                </span>
                {ativo && (
                  <span className="pointer-events-none absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-[10px] bg-ink text-paper" aria-hidden="true">
                    <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2.5 6.5l2.5 2.5 4.5-5.5" />
                    </svg>
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          void receberArquivos(e.dataTransfer.files);
        }}
        className={`rounded-3xl border-2 border-dashed p-8 text-center transition-colors md:p-12 ${
          arrastando ? "border-ink bg-white" : "border-line bg-white/60"
        }`}
      >
        <svg className="mx-auto mb-4 h-10 w-10 text-ink/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 16V4m0 0l-4 4m4-4l4 4" />
          <path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
        </svg>
        <p className="font-display text-xl font-medium">Solte aqui o arquivo da etiqueta</p>
        <p className="mt-1 text-sm text-ink/60">ZPL em .txt, .zpl ou .zip (pode ser mais de um arquivo)</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <label className="cursor-pointer rounded-[10px] bg-ink px-6 py-3 font-medium text-paper transition-colors hover:bg-inkdeep focus-within:ring-2 focus-within:ring-gold focus-within:ring-offset-2">
            Escolher arquivo
            <input
              type="file"
              className="sr-only"
              accept=".txt,.zpl,.zip,.prn,.lbl,text/plain,application/zip"
              multiple
              onChange={(e) => {
                void receberArquivos(e.target.files || []);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setIgnorados([]);
              rolar.current = true;
              setFonte({ tipo: "texto", texto: EXEMPLO });
            }}
            className="rounded-[10px] border-[1.5px] border-ink px-6 py-3 font-medium transition-colors hover:bg-ink hover:text-paper"
          >
            Testar com uma etiqueta de exemplo
          </button>
        </div>
      </div>

      <details className="rounded-2xl border border-line bg-white/60 p-4">
        <summary className="cursor-pointer font-medium">Ou cole o texto do ZPL</summary>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={8}
          spellCheck={false}
          placeholder="^XA ... ^XZ"
          aria-label="Texto do ZPL"
          className="mt-3 w-full rounded-xl border border-line bg-white p-3 font-mono text-xs outline-none focus:border-ink"
        />
        <button
          type="button"
          disabled={!texto.trim() || ocupado}
          onClick={() => {
            setIgnorados([]);
            rolar.current = true;
            setFonte({ tipo: "texto", texto });
          }}
          className="mt-3 rounded-[10px] bg-ink px-6 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-inkdeep disabled:cursor-not-allowed disabled:opacity-50"
        >
          Converter texto
        </button>
      </details>

      <label className="flex max-w-xl items-start gap-3 rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
        <input type="checkbox" checked={repetir} onChange={(e) => setRepetir(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0A3342]" />
        <span>
          Repetir a etiqueta conforme a quantidade pedida no arquivo
          <span className="block text-xs text-ink/50">É o ^PQ do ZPL. Desmarque para uma etiqueta só de cada.</span>
        </span>
      </label>

      <details className="text-sm">
        <summary className="cursor-pointer text-ink/70">Opções avançadas</summary>
        <label className="mt-3 block max-w-sm">
          <span className="mb-1 block text-sm font-medium">Resolução da impressora do arquivo</span>
          <select
            value={dpmm}
            onChange={(e) => setDpmm(Number(e.target.value))}
            className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-ink"
          >
            <option value={0}>Automática (recomendado)</option>
            <option value={8}>203 dpi (8 pontos por mm), a mais comum</option>
            <option value={12}>300 dpi (12 pontos por mm)</option>
            <option value={24}>600 dpi (24 pontos por mm)</option>
          </select>
          <span className="mt-1 block text-xs text-ink/50">O ZPL não informa a resolução. No modo automático ela é deduzida do tamanho da etiqueta; mude só se o PDF sair com a medida errada.</span>
        </label>
      </details>

      <div aria-live="polite">
        {ocupado && (
          <div role="status" className="rounded-2xl border border-line bg-white p-4 text-sm">
            Convertendo{progresso.total ? `: etiqueta ${progresso.feitas} de ${progresso.total}` : "…"}
          </div>
        )}
        {status === "erro" && (
          <div role="alert" className="rounded-2xl border border-clay/40 bg-clay/10 p-4 text-sm">
            {mensagem}
          </div>
        )}
      </div>

      {ignorados.length > 0 && (
        <p className="rounded-2xl border border-line bg-white p-4 text-sm text-ink/70">
          Arquivos que não pareciam ZPL e foram ignorados: {ignorados.join(", ")}
        </p>
      )}

      {conv && resultado && (
        <section
          ref={secaoResultado}
          className={`rounded-3xl border border-line bg-white p-6 transition-opacity ${ocupado ? "opacity-60" : ""}`}
          aria-label="Resultado da conversão"
        >
          <p className="mb-1 text-sm text-ink/60">{FORMATOS.find((f) => f.id === resultado.formato)?.titulo}</p>
          <p className="font-display text-xl font-medium">
            {conv.etiquetas === 1 ? "1 etiqueta pronta" : `${conv.etiquetas} etiquetas prontas`}
            <span className="font-body text-base font-normal text-ink/60">
              {" "}
              em um PDF de {conv.paginas === 1 ? "1 página" : `${conv.paginas} páginas`}
            </span>
          </p>

          {conv.avisos.length > 0 && (
            <ul className="mt-4 space-y-1 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm">
              {conv.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href={resultado.pdfUrl}
              download={FORMATOS.find((f) => f.id === resultado.formato)?.arquivo ?? "etiquetas.pdf"}
              className="rounded-[10px] bg-gold px-6 py-3 font-medium text-inkdeep transition-colors hover:bg-goldlight"
            >
              Baixar PDF
            </a>
            <a
              href={resultado.pdfUrl}
              target="_blank"
              rel="noopener"
              className="rounded-[10px] border-[1.5px] border-ink px-6 py-3 font-medium transition-colors hover:bg-ink hover:text-paper"
            >
              Abrir para imprimir
            </a>
          </div>

          <ul className={`mt-6 grid gap-4 ${conv.previas.length === 1 ? "max-w-xs grid-cols-1" : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4"}`}>
            {conv.previas.slice(0, PREVIAS_VISIVEIS).map((p, i) => (
              <li key={i}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Prévia da etiqueta ${i + 1}`} className="w-full border border-line bg-white" />
                <p className="mt-1 text-xs text-ink/50">
                  {ehTamanhoPadrao(p.larguraMm, p.alturaMm) ? "100 × 150" : `${Math.round(p.larguraMm)} × ${Math.round(p.alturaMm)}`} mm
                  {p.copias > 1 ? ` · ${p.copias} cópias` : ""}
                </p>
              </li>
            ))}
          </ul>
          {conv.previas.length > PREVIAS_VISIVEIS && (
            <p className="mt-3 text-sm text-ink/60">Mais {conv.previas.length - PREVIAS_VISIVEIS} etiquetas no PDF.</p>
          )}
        </section>
      )}

      <p className="text-xs text-ink/50">
        A conversão acontece no seu navegador: o arquivo não é enviado nem guardado em nenhum servidor. Antes de imprimir muitas etiquetas,
        imprima uma e teste a leitura do código.
      </p>
    </div>
  );
}
