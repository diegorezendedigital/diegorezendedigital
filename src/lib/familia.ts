// Família de produtos (coluna grupo) funcionando como pai e filhos.
// O pai não é um produto a mais no armazém: os dados da família são os que a maioria dos filhos tem.
// Em cada campo, quem tem o valor da família segue a família; quem tem outro valor tem valor próprio.
// Mudar a família muda só os filhos que seguem; os de valor próprio continuam como estão.
import type { Product } from "@/lib/types";

export type CampoFamilia = "custo" | "peso" | "ncm" | "cnpj";
export const CAMPOS_FAMILIA: CampoFamilia[] = ["custo", "peso", "ncm", "cnpj"];

const r2 = (v: number) => Math.round(v * 100) / 100;
const numero = (v: unknown) => (v == null || v === "" ? "" : String(Number(v)));

/** Valor do campo no produto, em texto comparável (peso e medidas vão juntos: "peso|comprimento|largura|altura"). */
export function valorFamilia(p: Product, c: CampoFamilia): string {
  if (c === "custo") return String(r2(Number(p.cost_price) || 0));
  if (c === "peso") return [p.peso_kg, p.comprimento_cm, p.largura_cm, p.altura_cm].map(numero).join("|");
  if (c === "ncm") return (p.ncm ?? "").trim();
  return p.company_id ?? "";
}

/** Campo sem valor (custo zero, sem peso nem medidas, sem NCM, sem CNPJ). */
export function vazioFamilia(c: CampoFamilia, v: string): boolean {
  if (c === "custo") return !(Number(v) > 0);
  if (c === "peso") return v.split("|").every((x) => x === "");
  return v === "";
}

/** Valor da família em cada campo: o mais comum entre os filhos (empate: o do primeiro filho).
 *  null quando cada filho tem um valor diferente. */
export function valoresDaFamilia(filhos: Product[]): Record<CampoFamilia, string | null> {
  const r = { custo: null, peso: null, ncm: null, cnpj: null } as Record<CampoFamilia, string | null>;
  CAMPOS_FAMILIA.forEach((c) => {
    const cont = new Map<string, number>();
    filhos.forEach((p) => {
      const v = valorFamilia(p, c);
      cont.set(v, (cont.get(v) ?? 0) + 1);
    });
    let melhor = "";
    let maior = 0;
    filhos.forEach((p) => {
      const v = valorFamilia(p, c);
      const q = cont.get(v) ?? 0;
      if (q > maior) {
        maior = q;
        melhor = v;
      }
    });
    r[c] = maior === 0 || (filhos.length > 1 && maior < 2) ? null : melhor;
  });
  return r;
}

/** O que gravar no produto para ele ficar com o valor da família. */
export function alteracaoFamilia(c: CampoFamilia, v: string): Record<string, string | number | null> {
  if (c === "custo") return { cost_price: Number(v) || 0, cost_updated_at: new Date().toISOString() };
  if (c === "peso") {
    const [peso, comp, larg, alt] = v.split("|");
    const f = (x: string | undefined) => (x == null || x === "" ? null : Number(x));
    return { peso_kg: f(peso), comprimento_cm: f(comp), largura_cm: f(larg), altura_cm: f(alt) };
  }
  if (c === "ncm") return { ncm: v || null };
  return { company_id: v || null };
}
