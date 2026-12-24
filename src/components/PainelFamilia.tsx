"use client";

// Painel da família (pai e filhos): os dados da família são os que a maioria dos produtos tem.
// Salvar aplica o novo valor aos produtos que seguem a família; os de valor próprio não mudam.
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { brl, campo, formatarCnpj, num } from "@/lib/types";
import type { Company, Product } from "@/lib/types";
import { CAMPOS_FAMILIA, alteracaoFamilia, valorFamilia, valoresDaFamilia, vazioFamilia } from "@/lib/familia";
import type { CampoFamilia } from "@/lib/familia";

const NOME_CAMPO: Record<CampoFamilia, string> = { custo: "Custo", peso: "Peso e medidas", ncm: "NCM", cnpj: "CNPJ de compra" };
const PROPRIO: Record<CampoFamilia, string> = { custo: "Custo próprio", peso: "Peso e medidas próprios", ncm: "NCM próprio", cnpj: "CNPJ de compra próprio" };
const SEM: Record<CampoFamilia, string> = { custo: "Sem custo", peso: "Sem peso e medidas", ncm: "Sem NCM", cnpj: "Sem CNPJ de compra" };
const r2 = (v: number) => Math.round(v * 100) / 100;
const parte = (v: string | undefined) => (v ? campo(Number(v)) : "");

export default function PainelFamilia({
  nome,
  filhos,
  empresas,
  onFechar,
  onAtualizado,
  onVerProdutos,
}: {
  nome: string;
  filhos: Product[];
  empresas: Company[];
  onFechar: () => void;
  onAtualizado: () => Promise<void> | void;
  onVerProdutos: () => void;
}) {
  const fechar = useRef<HTMLButtonElement>(null);
  const aoFechar = useRef(onFechar);
  aoFechar.current = onFechar;
  const valores = useMemo(() => valoresDaFamilia(filhos), [filhos]);
  const assinatura = JSON.stringify(valores);
  const [custo, setCusto] = useState("");
  const [medidas, setMedidas] = useState({ peso: "", comp: "", larg: "", alt: "" });
  const [ncm, setNcm] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  // Só ao abrir: foco no X e Esc fecha
  useEffect(() => {
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") aoFechar.current();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  // Formulário com os dados da família (refaz quando os produtos mudam)
  useEffect(() => {
    setCusto(valores.custo != null && Number(valores.custo) > 0 ? campo(Number(valores.custo)) : "");
    const [peso, comp, larg, alt] = (valores.peso ?? "|||").split("|");
    setMedidas({ peso: parte(peso), comp: parte(comp), larg: parte(larg), alt: parte(alt) });
    setNcm(valores.ncm ?? "");
    setCnpj(valores.cnpj ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura]);

  const nomeEmpresa = (id: string) => {
    const e = empresas.find((x) => x.id === id);
    return e ? `${e.name}${e.cnpj ? ` (${formatarCnpj(e.cnpj)})` : ""}` : id ? "empresa removida" : "sem CNPJ";
  };
  const mostrar = (c: CampoFamilia, v: string) => {
    if (c === "custo") return Number(v) > 0 ? brl(Number(v)) : "sem custo";
    if (c === "peso") {
      const [peso, comp, larg, alt] = v.split("|");
      const dims = comp && larg && alt ? `${campo(Number(comp))} × ${campo(Number(larg))} × ${campo(Number(alt))} cm` : "";
      return [peso ? `${campo(Number(peso))} kg` : "sem peso", dims].filter(Boolean).join(", ");
    }
    if (c === "ncm") return v || "sem NCM";
    return nomeEmpresa(v);
  };

  // Valor novo de cada campo, no mesmo formato de valorFamilia (custo vazio = não mexe)
  const novo: Record<CampoFamilia, string | null> = {
    custo: custo.trim() ? String(r2(num(custo))) : null,
    peso: [medidas.peso, medidas.comp, medidas.larg, medidas.alt].map((x) => (x.trim() ? String(num(x)) : "")).join("|"),
    ncm: ncm.replace(/\D/g, ""),
    cnpj,
  };
  const seguem = (c: CampoFamilia) => (valores[c] == null ? [] : filhos.filter((p) => valorFamilia(p, c) === valores[c]));
  const mudancas = CAMPOS_FAMILIA.filter((c) => {
    const v = novo[c];
    if (v == null) return false;
    if (valores[c] == null) return c === "peso" ? v !== "|||" : v !== "";
    return v !== valores[c];
  });
  // Quem muda: os que seguem a família; sem valor comum, todos
  const alvoDe = (c: CampoFamilia) => (valores[c] == null ? filhos : seguem(c));

  async function gravar(c: CampoFamilia, v: string, alvo: Product[]): Promise<boolean> {
    for (let i = 0; i < alvo.length; i += 100) {
      const r = await supabase.from("products").update(alteracaoFamilia(c, v)).in("id", alvo.slice(i, i + 100).map((p) => p.id));
      if (r.error) return false;
    }
    return true;
  }

  async function salvar() {
    setErro("");
    setAviso("");
    if (mudancas.length === 0) return;
    const linhas = mudancas.map((c) => `${NOME_CAMPO[c]}: ${mostrar(c, novo[c] as string)} em ${alvoDe(c).length} produto(s)`);
    const proprios = mudancas.reduce((t, c) => t + (filhos.length - alvoDe(c).length), 0);
    if (!confirm(`Aplicar na família “${nome}”?\n\n${linhas.join("\n")}${proprios ? "\n\nOs produtos com valor próprio não mudam." : ""}`)) return;
    setOcupado(true);
    let falhou = false;
    try {
      for (const c of mudancas) if (!(await gravar(c, novo[c] as string, alvoDe(c)))) falhou = true;
    } finally {
      setOcupado(false);
    }
    await onAtualizado();
    if (falhou) setErro("Não foi possível aplicar em todos os produtos. Confira a lista e tente de novo.");
    else setAviso("Família atualizada.");
  }

  async function igualar(p: Product, c: CampoFamilia) {
    const v = valores[c];
    if (v == null) return;
    setErro("");
    setAviso("");
    setOcupado(true);
    const ok = await gravar(c, v, [p]);
    setOcupado(false);
    await onAtualizado();
    if (!ok) setErro("Não foi possível atualizar o produto. Tente de novo.");
  }

  const estoque = filhos.reduce((t, p) => t + (Number(p.stock_qty) || 0), 0);
  const ajuda = (c: CampoFamilia) =>
    valores[c] == null ? "Cada produto tem um valor diferente: salvar aplica em todos." : `${seguem(c).length} de ${filhos.length} seguem a família`;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="painel-familia-titulo">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onFechar} aria-hidden="true" />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-[520px] flex-col bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 pb-4 pt-5">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">Família</p>
            <h2 id="painel-familia-titulo" className="line-clamp-2 text-base font-semibold leading-snug text-slate-900">
              {nome}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {filhos.length} {filhos.length === 1 ? "produto" : "produtos"}, {campo(estoque)} un. em estoque
            </p>
          </div>
          <button
            ref={fechar}
            type="button"
            onClick={onFechar}
            aria-label="Fechar família"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
          <section aria-labelledby="familia-dados">
            <h3 id="familia-dados" className="text-sm font-semibold text-slate-900">
              Dados da família
            </h3>
            <p className="mt-1 text-xs leading-snug text-slate-500">
              São os dados que a maioria dos produtos tem. Ao salvar, os produtos que seguem a família mudam junto; os que têm valor próprio continuam como
              estão.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="familia-custo">Custo un. (R$)</label>
                <input id="familia-custo" className="input" inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />
                <p className="mt-1 text-[11px] text-slate-500">{ajuda("custo")}</p>
              </div>
              <div>
                <label className="label" htmlFor="familia-ncm">NCM</label>
                <input id="familia-ncm" className="input" inputMode="numeric" value={ncm} onChange={(e) => setNcm(e.target.value)} />
                <p className="mt-1 text-[11px] text-slate-500">{ajuda("ncm")}</p>
              </div>
              <div className="col-span-2">
                <span className="label">Peso e medidas da embalagem</span>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ["peso", "Peso (kg)"],
                      ["comp", "Compr. (cm)"],
                      ["larg", "Larg. (cm)"],
                      ["alt", "Alt. (cm)"],
                    ] as const
                  ).map(([k, rot]) => (
                    <div key={k}>
                      <label className="text-[11px] text-slate-500" htmlFor={`familia-${k}`}>
                        {rot}
                      </label>
                      <input
                        id={`familia-${k}`}
                        className="input px-2"
                        inputMode="decimal"
                        value={medidas[k]}
                        onChange={(e) => setMedidas((m) => ({ ...m, [k]: e.target.value }))}
                      />
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{ajuda("peso")}</p>
              </div>
              <div className="col-span-2">
                <label className="label" htmlFor="familia-cnpj">CNPJ de compra</label>
                <select id="familia-cnpj" className="input" value={cnpj} onChange={(e) => setCnpj(e.target.value)}>
                  <option value="">—</option>
                  {empresas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.cnpj ? ` · ${formatarCnpj(c.cnpj)}` : ""}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">{ajuda("cnpj")}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" className="btn" disabled={ocupado || mudancas.length === 0} onClick={salvar}>
                {ocupado ? "Salvando…" : "Salvar e aplicar aos produtos"}
              </button>
              {aviso && (
                <span className="text-sm font-medium text-emerald-700" role="status">
                  {aviso}
                </span>
              )}
              {erro && (
                <span className="text-sm text-red-700" role="alert">
                  {erro}
                </span>
              )}
            </div>
          </section>

          <section aria-labelledby="familia-produtos" className="border-t border-slate-100 pt-4">
            <h3 id="familia-produtos" className="mb-2 text-sm font-semibold text-slate-900">
              Produtos da família ({filhos.length})
            </h3>
            <ul className="divide-y divide-slate-100">
              {filhos.map((p) => {
                const proprios = CAMPOS_FAMILIA.filter((c) => valores[c] != null && valorFamilia(p, c) !== valores[c]);
                return (
                  <li key={p.id} className="py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-slate-900" title={p.name}>
                          {p.name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">{p.sku || "sem SKU"}</p>
                      </div>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">{campo(Number(p.stock_qty) || 0)} un.</span>
                    </div>
                    {proprios.length === 0 ? (
                      <p className="mt-1 text-[11px] font-medium text-emerald-700">segue a família</p>
                    ) : (
                      <ul className="mt-1 space-y-1">
                        {proprios.map((c) => (
                          <li key={c} className="flex flex-wrap items-baseline gap-x-2 text-[11px]">
                            <span className="text-amber-700">
                              {vazioFamilia(c, valorFamilia(p, c)) ? SEM[c] : `${PROPRIO[c]}: ${mostrar(c, valorFamilia(p, c))}`}
                            </span>
                            <button type="button" className="text-brand hover:underline disabled:opacity-50" disabled={ocupado} onClick={() => igualar(p, c)}>
                              usar o da família
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <div className="flex gap-2 border-t border-slate-100 px-6 py-3">
          <button type="button" onClick={onVerProdutos} className="btn-ghost flex-1">
            Ver na lista
          </button>
          <button type="button" onClick={onFechar} className="btn flex-1">
            Fechar
          </button>
        </div>
      </aside>
    </div>
  );
}
