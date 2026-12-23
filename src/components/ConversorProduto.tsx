"use client";

import { useMemo, useRef, useState } from "react";
import { criarZip } from "@/lib/zip-simples";
import { lerInbound } from "@/lib/etiquetas-full/inbound-ml";
import { lerInboundShopee } from "@/lib/etiquetas-full/inbound-shopee";
import { lerEtiquetasMagalu } from "@/lib/etiquetas-full/inbound-magalu";
import {
  gerarPdf,
  montarPaginas,
  OPCOES_PADRAO,
  paginaSvg,
  type EtiquetaProduto,
  type Marca,
  type Modo,
  type Opcoes,
} from "@/lib/etiquetas-full/etiqueta-produto";

interface Linha {
  id: number;
  marcar: boolean;
  codigo: string;
  sku: string;
  titulo: string;
  copias: string;
  nota: string;
}

const EXEMPLO: Omit<Linha, "id">[] = [
  { marcar: true, codigo: "ABCD12345", sku: "SKU-EXEMPLO-01", titulo: "Garrafa Térmica Inox 1 Litro Preta", copias: "12", nota: "Etiquetagem obrigatória" },
  { marcar: true, codigo: "WXYZ67890", sku: "SKU-EXEMPLO-02", titulo: "Organizador de Gavetas Kit com 6 Peças Transparente", copias: "30", nota: "Etiquetagem obrigatória" },
];

const EXEMPLO_SHOPEE: Omit<Linha, "id">[] = [
  { marcar: true, codigo: "11122233344_155566677788", sku: "SKU-EXEMPLO-01", titulo: "Garrafa Térmica Inox 1 Litro Preta:500ml", copias: "12", nota: "Exemplo" },
  { marcar: true, codigo: "99988877766_155544433322", sku: "SKU-EXEMPLO-02", titulo: "Organizador de Gavetas Kit com 6 Peças Transparente:Branco", copias: "30", nota: "Exemplo" },
];

const EXEMPLO_MAGALU: Omit<Linha, "id">[] = [
  { marcar: true, codigo: "FULL-9900001", sku: "SKU-EXEMPLO-01", titulo: "Garrafa Térmica Inox 1 Litro Preta", copias: "12", nota: "Exemplo" },
  { marcar: true, codigo: "FULL-9900002", sku: "SKU-EXEMPLO-02", titulo: "Organizador de Gavetas Kit com 6 Peças Transparente", copias: "30", nota: "Exemplo" },
];

const FORMATOS_MAGALU: { id: Modo; titulo: string; detalhe: string }[] = [
  { id: "rolo", titulo: "Rolo térmico, 2 colunas de 40 × 25 mm", detalhe: "O tamanho da etiqueta da Magalu: uma linha com 2 etiquetas por página, para a impressora térmica." },
  { id: "a4", titulo: "Folha A4 com 18 etiquetas", detalhe: "Etiquetas de 63,5 × 46,6 mm, 3 colunas por 6 linhas. Para a impressora comum." },
];

const FORMATOS_SHOPEE: { id: Modo; titulo: string; detalhe: string }[] = [
  { id: "original", titulo: "Original da Shopee, 60 × 40 mm", detalhe: "Uma etiqueta por página, no tamanho do Print Barcode da Shopee." },
  { id: "rolo", titulo: "Rolo térmico, 2 colunas de 40 × 25 mm", detalhe: "Uma linha com 2 etiquetas por página. Para a impressora térmica." },
  { id: "a4", titulo: "Folha A4 com 18 etiquetas", detalhe: "Etiquetas de 63,5 × 46,6 mm, com a etiqueta de 60 × 40 mm no centro de cada uma." },
];

const FORMATOS: { id: Modo; titulo: string; detalhe: string }[] = [
  { id: "a4", titulo: "Folha A4 com 18 etiquetas", detalhe: "Etiquetas de 63,5 × 46,6 mm, 3 colunas por 6 linhas. Para a impressora comum." },
  { id: "rolo", titulo: "Rolo térmico, 2 colunas de 40 × 25 mm", detalhe: "Uma linha com 2 etiquetas por página. Para a impressora térmica." },
];

let proximoId = 1;

export default function ConversorProduto({ marca = "ml" }: { marca?: Marca }) {
  const shopee = marca === "shopee";
  const magalu = marca === "magalu";
  const codigoOk = (c: string) => (shopee ? /^[A-Za-z0-9_-]{3,40}$/ : magalu ? /^[A-Za-z0-9-]{4,30}$/ : /^[A-Za-z0-9]{3,20}$/).test(c.trim());
  const [vendedor, setVendedor] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [frete, setFrete] = useState("");
  const [avisos, setAvisos] = useState<string[]>([]);
  const [erro, setErro] = useState("");
  const [lendo, setLendo] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [o, setO] = useState<Opcoes>(shopee ? { ...OPCOES_PADRAO, modo: "original" } : magalu ? { ...OPCOES_PADRAO, modo: "rolo" } : OPCOES_PADRAO);
  const [pagina, setPagina] = useState(0);
  const [previa, setPrevia] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);

  const mudar = (p: Partial<Opcoes>) => setO((a) => ({ ...a, ...p }));
  const editar = (id: number, p: Partial<Linha>) => setLinhas((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));

  async function ler(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro("");
    setLendo(true);
    try {
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      if (magalu) {
        // Magalu: o arquivo é o ZPL das etiquetas de produto do agendamento (cada ^XA…^XZ é uma unidade)
        const texto = new TextDecoder("utf-8").decode(bytes);
        if (texto.startsWith("%PDF")) throw new Error("Envie o arquivo ZPL (.txt) das etiquetas de produto do agendamento, e não o PDF.");
        const rm = lerEtiquetasMagalu(texto);
        if (!rm.itens.length) throw new Error("Não encontrei etiquetas de produto da Magalu nesse arquivo. Confira se é o ZPL das etiquetas de produto do agendamento ou adicione os produtos à mão.");
        setAvisos(rm.avisos);
        setVendedor(rm.itens.find((i) => i.vendedor)?.vendedor ?? "");
        setLinhas(
          rm.itens.map((i) => ({
            id: proximoId++,
            marcar: true,
            codigo: i.codigo,
            sku: i.sku,
            titulo: i.titulo,
            copias: String(i.unidades),
            nota: "",
          })),
        );
        setPagina(0);
        setPrevia(0);
        setLendo(false);
        return;
      }
      if (shopee) {
        const rs = lerInboundShopee(bytes);
        if (!rs.itens.length) throw new Error("Não encontrei produtos nesse PDF. Confira se é o Shopee Picking List do envio ou adicione os produtos à mão.");
        setFrete(rs.asn);
        setAvisos(rs.avisos);
        setLinhas(
          rs.itens.map((i) => ({
            id: proximoId++,
            marcar: true,
            codigo: i.idShopee,
            sku: i.skuVendedor,
            titulo: i.variacao ? `${i.nome}:${i.variacao}` : i.nome,
            copias: String(i.unidades ?? 1),
            nota: i.skuArmazem ? `SKU do armazém ${i.skuArmazem}` : "",
          })),
        );
        setPagina(0);
        setPrevia(0);
        setLendo(false);
        return;
      }
      const r = lerInbound(bytes, arquivo.name);
      if (!r.itens.length) throw new Error("Não encontrei produtos nesse PDF. Confira se é a lista de produtos do envio do Full ou adicione os produtos à mão.");
      setFrete(r.frete);
      setAvisos(r.avisos);
      setLinhas(
        r.itens.map((i) => ({
          id: proximoId++,
          marcar: i.identificacao !== "universal",
          codigo: i.codigoMl,
          sku: i.sku,
          titulo: i.titulo,
          copias: String(i.unidades ?? 1),
          nota: i.identificacaoTexto,
        })),
      );
      setPagina(0);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui ler esse arquivo.");
    }
    setLendo(false);
  }

  const itens: EtiquetaProduto[] = useMemo(
    () =>
      linhas
        .filter((l) => l.marcar && codigoOk(l.codigo))
        .map((l) => ({
          codigo: shopee ? l.codigo.trim() : l.codigo.trim().toUpperCase(),
          sku: l.sku,
          titulo: l.titulo,
          copias: Math.max(0, Math.min(5000, parseInt(l.copias, 10) || 0)),
          ...(magalu ? { vendedor } : {}),
        })),
    [linhas, vendedor, magalu, shopee],
  );
  const total = itens.reduce((a, i) => a + i.copias, 0);
  const grupos = useMemo(
    () => itens.filter((i) => i.copias > 0).map((i) => ({ item: i, paginas: montarPaginas([i], { ...o, frete, marca })})),
    [itens, o, frete],
  );
  const iPrevia = Math.min(previa, Math.max(0, grupos.length - 1));
  const paginas = grupos.length ? grupos[iPrevia].paginas : [];
  const atual = Math.min(pagina, Math.max(0, paginas.length - 1));
  const invalidas = linhas.filter((l) => l.marcar && !codigoOk(l.codigo)).length;

  const nomePdf = (i: EtiquetaProduto) => `etiquetas-${o.modo}-${i.codigo}${frete ? "-" + frete : ""}.pdf`;

  function salvar(dados: Uint8Array, nome: string, tipo: string) {
    const url = URL.createObjectURL(new Blob([dados as BlobPart], { type: tipo }));
    const a = document.createElement("a");
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function baixarUm(i: number) {
    salvar(gerarPdf(grupos[i].paginas), nomePdf(grupos[i].item), "application/pdf");
  }

  function baixarZip() {
    const arquivos = grupos.map((g) => ({ nome: nomePdf(g.item), dados: gerarPdf(g.paginas) }));
    salvar(criarZip(arquivos), `etiquetas-produto-${shopee ? "shopee-" : magalu ? "magalu-" : ""}${o.modo}${frete ? "-" + frete : ""}.zip`, "application/zip");
  }

  const campo = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-ink focus:outline-none";
  const num = (v: number, set: (n: number) => void, passo = 0.1) => (
    <input type="number" step={passo} value={v} onChange={(e) => set(parseFloat(e.target.value) || 0)} className={campo} />
  );

  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 font-display text-xl font-semibold">{magalu ? "1. Envie o ZPL das etiquetas de produto" : "1. Envie o PDF do envio (inbound)"}</h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setArrastando(true);
          }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastando(false);
            ler(e.dataTransfer.files[0]);
          }}
          className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${arrastando ? "border-gold bg-gold/10" : "border-line bg-white/60"}`}
        >
          <p className="mb-1 font-medium">
            {magalu ? "Solte aqui o arquivo ZPL (.txt) das etiquetas de produto do agendamento" : shopee ? "Solte aqui o PDF Shopee Picking List (FBSIN)" : <>Solte aqui o PDF &quot;Lista de produtos e instruções de preparação&quot;</>}
          </p>
          <p className="mb-4 text-sm text-ink/60">Ele fica no seu navegador: nada é enviado para fora.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => entrada.current?.click()} className="rounded-[10px] bg-ink px-6 py-3 text-sm font-medium text-paper hover:bg-inkdeep">
              {lendo ? "Lendo..." : magalu ? "Escolher arquivo" : "Escolher PDF"}
            </button>
            <button
              type="button"
              onClick={() => {
                setFrete("");
                setAvisos([]);
                setErro("");
                if (magalu) setVendedor("MINHA LOJA LTDA");
                setLinhas((shopee ? EXEMPLO_SHOPEE : magalu ? EXEMPLO_MAGALU : EXEMPLO).map((x) => ({ ...x, id: proximoId++ })));
              }}
              className="rounded-[10px] border-[1.5px] border-ink px-6 py-3 text-sm font-medium hover:bg-ink hover:text-paper"
            >
              Testar com exemplo
            </button>
          </div>
          <input ref={entrada} type="file" accept={magalu ? ".txt,.zpl,.prn,text/plain" : "application/pdf,.pdf"} className="sr-only" onChange={(e) => ler(e.target.files?.[0])} />
        </div>
        {erro && <p className="mt-3 rounded-xl border border-clay/40 bg-clay/10 p-3 text-sm">{erro}</p>}
      </section>

      {linhas.length > 0 && (
        <section>
          <h2 className="mb-1 font-display text-xl font-semibold">2. Confira os produtos</h2>
          {magalu ? (
            <div className="mb-3 space-y-3">
              <p className="text-sm text-ink/60">
                Cada etiqueta leva o vendedor, o título, o COD.SELLER, o código de barras do código FULL- e a linha MAGALU ENTREGAS, como a etiqueta da Magalu. A quantidade é o número de etiquetas: uma por unidade.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-ink/60">
                  Nº do agendamento (opcional, vai pequeno em cada etiqueta)
                  <input value={frete} onChange={(e) => setFrete(e.target.value.replace(/[^0-9A-Za-z-]/g, ""))} placeholder="ex.: 260540" className={`${campo} mt-1`} />
                </label>
                <label className="text-xs text-ink/60">
                  Vendedor (linha de cima da etiqueta)
                  <input value={vendedor} onChange={(e) => setVendedor(e.target.value)} className={`${campo} mt-1`} />
                </label>
              </div>
            </div>
          ) : (
          <p className="mb-3 text-sm text-ink/60">
            {frete ? `${shopee ? "Envio" : "Frete nº"} ${frete}. ` : ""}{shopee ? "Cada etiqueta leva o QR Code do Shopee SKU ID, o título com a variação e o SKU. A quantidade é o número de etiquetas." : <>Cada etiqueta leva o código de barras do Código ML. A quantidade é o número de etiquetas. Produtos com &quot;Código universal&quot; não precisam de etiqueta e vêm desmarcados.</>}
          </p>
          )}
          {avisos.length > 0 && (
            <ul className="mb-3 space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
          <div className="space-y-3">
            {linhas.map((l) => {
              const ruim = l.marcar && !codigoOk(l.codigo);
              return (
                <div key={l.id} className={`rounded-2xl border bg-white/60 p-4 ${l.marcar ? "border-line" : "border-line opacity-60"}`}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" checked={l.marcar} onChange={(e) => editar(l.id, { marcar: e.target.checked })} className="h-4 w-4 accent-ink" />
                      Imprimir
                    </label>
                    <span className="text-xs text-ink/60">{l.nota}</span>
                    <button type="button" onClick={() => setLinhas((x) => x.filter((y) => y.id !== l.id))} className="text-sm text-clay hover:underline">
                      Remover
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[1fr_1fr_6rem]">
                    <label className="text-xs text-ink/60">
                      {shopee ? "Shopee SKU ID (barcode)" : magalu ? "Código FULL (código de barras)" : "Código ML"}
                      <input value={l.codigo} onChange={(e) => editar(l.id, { codigo: e.target.value })} className={`${campo} mt-1 font-mono ${ruim ? "border-clay" : ""}`} />
                    </label>
                    <label className="text-xs text-ink/60">
                      SKU
                      <input value={l.sku} onChange={(e) => editar(l.id, { sku: e.target.value })} className={`${campo} mt-1`} />
                    </label>
                    <label className="text-xs text-ink/60">
                      Etiquetas
                      <input inputMode="numeric" value={l.copias} onChange={(e) => editar(l.id, { copias: e.target.value.replace(/\D/g, "") })} className={`${campo} mt-1`} />
                    </label>
                  </div>
                  <label className="mt-3 block text-xs text-ink/60">
                    Título do anúncio
                    <input value={l.titulo} onChange={(e) => editar(l.id, { titulo: e.target.value })} className={`${campo} mt-1`} />
                  </label>
                  {ruim && (
                    <p className="mt-2 text-xs text-clay">
                      {shopee ? "O Shopee SKU ID tem números e _ (ex.: 44918560577_138488477934)." : magalu ? "O código da Magalu começa com FULL- (ex.: FULL-9901200)." : "O Código ML tem letras e números (ex.: SJTD95770)."}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setLinhas((x) => [...x, { id: proximoId++, marcar: true, codigo: "", sku: "", titulo: "", copias: "1", nota: "Adicionado à mão" }])}
            className="mt-3 rounded-[10px] border-[1.5px] border-ink px-5 py-2 text-sm font-medium hover:bg-ink hover:text-paper"
          >
            + Adicionar produto
          </button>
        </section>
      )}

      {linhas.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-xl font-semibold">3. Escolha o papel</h2>
          <fieldset className="grid gap-3 md:grid-cols-2">
            <legend className="sr-only">Formato</legend>
            {(shopee ? FORMATOS_SHOPEE : magalu ? FORMATOS_MAGALU : FORMATOS).map((f) => {
              const ativo = o.modo === f.id;
              return (
                <label key={f.id} className="relative block cursor-pointer">
                  <input type="radio" name="modo" checked={ativo} onChange={() => mudar({ modo: f.id })} className="peer sr-only" />
                  <span
                    className={`block h-full rounded-2xl border p-4 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold ${
                      ativo ? "border-ink bg-white shadow-sm ring-1 ring-ink" : "border-line bg-white/60 hover:border-ink/40"
                    }`}
                  >
                    <span className="block font-medium">{f.titulo}</span>
                    <span className="mt-1 block text-sm text-ink/60">{f.detalhe}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {o.modo === "a4" ? (
              <label className="text-sm">
                Começar na etiqueta nº (folha já usada)
                <input type="number" min={1} max={18} value={o.a4Inicio} onChange={(e) => mudar({ a4Inicio: parseInt(e.target.value, 10) || 1 })} className={`${campo} mt-1`} />
              </label>
            ) : null}
            <label className={`flex items-center gap-2 text-sm ${o.modo === "original" ? "hidden" : ""}`}>
              <input
                type="checkbox"
                checked={o.modo === "a4" ? o.folhaPorProduto : o.linhaPorProduto}
                onChange={(e) => mudar(o.modo === "a4" ? { folhaPorProduto: e.target.checked } : { linhaPorProduto: e.target.checked })}
                className="h-4 w-4 accent-ink"
              />
              {o.modo === "a4" ? "Cada produto em folha nova" : "Cada produto começa numa linha nova"}
            </label>
          </div>
          <details className="mt-3 rounded-2xl border border-line bg-white/60 p-4">
            <summary className="cursor-pointer text-sm font-medium">Ajustes de impressão</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {o.modo === "original" ? null : o.modo === "a4" ? (
                <>
                  <label className="text-sm">
                    Deslocar para a direita (mm)
                    {num(o.dx, (n) => mudar({ dx: n }))}
                  </label>
                  <label className="text-sm">
                    Deslocar para baixo (mm)
                    {num(o.dy, (n) => mudar({ dy: n }))}
                  </label>
                </>
              ) : (
                <>
                  <label className="text-sm">
                    Largura total do papel (mm)
                    {num(o.roloLargura, (n) => mudar({ roloLargura: Math.max(82, n) }), 0.5)}
                  </label>
                  <label className="text-sm">
                    Espaço entre as colunas (mm)
                    {num(o.roloEspaco, (n) => mudar({ roloEspaco: Math.max(0, n) }), 0.5)}
                  </label>
                  <label className="text-sm">
                    Resolução da impressora
                    <select value={o.dpi} onChange={(e) => mudar({ dpi: e.target.value === "300" ? 300 : 203 })} className={`${campo} mt-1`}>
                      <option value={203}>203 dpi (comum)</option>
                      <option value={300}>300 dpi</option>
                    </select>
                  </label>
                </>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={o.contorno} onChange={(e) => mudar({ contorno: e.target.checked })} className="h-4 w-4 accent-ink" />
                Desenhar o contorno das etiquetas (teste em papel comum)
              </label>
            </div>
          </details>
        </section>
      )}

      {grupos.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-xl font-semibold">4. Baixe e imprima</h2>
          <div className="rounded-2xl border border-line bg-white/60 p-5">
            <p className="mb-4 text-sm text-ink/70">
              {total} etiquetas em {grupos.length} {grupos.length === 1 ? "PDF" : "PDFs"}, um para cada produto. Cada etiqueta leva {magalu ? "o número do agendamento (se você informou)" : "o número do envio"} e a sua numeração.
              {invalidas > 0 ? ` ${invalidas} produto(s) com código inválido ficaram de fora.` : ""}
            </p>
            <ul className="mb-5 space-y-2">
              {grupos.map((g, i) => (
                <li key={g.item.codigo + i} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-paper px-4 py-3 ${i === iPrevia ? "border-ink" : "border-line"}`}>
                  <button type="button" onClick={() => { setPrevia(i); setPagina(0); }} className="min-w-0 flex-1 text-left">
                    <span className="block font-mono text-sm font-medium">{g.item.codigo}</span>
                    <span className="block truncate text-xs text-ink/60">
                      {g.item.copias} etiquetas, {g.paginas.length} {g.paginas.length === 1 ? "página" : "páginas"} · ver prévia
                    </span>
                  </button>
                  <button type="button" onClick={() => baixarUm(i)} className="rounded-[10px] bg-ink px-5 py-2 text-sm font-medium text-paper hover:bg-inkdeep">
                    Baixar PDF
                  </button>
                </li>
              ))}
            </ul>
            {grupos.length > 1 && (
              <div className="mb-5 text-center">
                <button type="button" onClick={baixarZip} className="rounded-[10px] bg-gold px-8 py-4 font-medium text-inkdeep transition-colors hover:bg-goldlight">
                  Baixar todos em um .zip
                </button>
              </div>
            )}
            <div className="mx-auto mb-4 max-w-md rounded-lg border border-line bg-white p-2 shadow-sm" dangerouslySetInnerHTML={{ __html: paginaSvg(paginas[atual]) }} />
            <div className="flex items-center justify-center gap-3 text-sm">
              <button type="button" disabled={atual === 0} onClick={() => setPagina(atual - 1)} className="rounded-[10px] border-[1.5px] border-ink px-4 py-1 disabled:opacity-30">
                Anterior
              </button>
              <span>
                {grupos[iPrevia].item.codigo}: página {atual + 1} de {paginas.length}
              </span>
              <button type="button" disabled={atual >= paginas.length - 1} onClick={() => setPagina(atual + 1)} className="rounded-[10px] border-[1.5px] border-ink px-4 py-1 disabled:opacity-30">
                Próxima
              </button>
            </div>
            <p className="mt-4 text-center text-xs text-ink/60">
              Imprima em 100% (tamanho real), sem &quot;ajustar à página&quot;. Faça um teste de leitura com uma etiqueta antes de imprimir tudo.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
