// Alertas da tela inicial: juntam a saúde das contas (Mercado Livre, Shopee e TikTok Shop) e dizem quais precisam de atenção.
// Regras conservadoras: só usam o que o próprio marketplace classifica (nível de reputação, nota da loja, penalidades);
// uma conta que não respondeu à leitura não vira alarme de "métrica ruim", só um aviso de acesso.

export type Gravidade = "grave" | "atencao";
export type AlertaConta = { id: string; canal: "ml" | "shopee" | "tiktok"; conta: string; gravidade: Gravidade; motivos: string[]; href: string };

type EntradaML = { ml_user_id: string; nickname: string | null; level_id?: string | null; ml_error?: string; metrics?: { claims?: { rate?: number }; cancellations?: { rate?: number } } | null };
type EntradaShopee = { shop_id: string; nome: string; nota?: number | null; penalidade?: number | null; falhas?: number; erro?: string };
type EntradaTikTok = { shop_id: string; nome: string; erro?: string; produtos?: { reprovados: number | null; congelados: number | null; desativados_tiktok: number | null } };

const NOME_NIVEL = ["vermelha", "laranja", "amarela", "verde-clara", "verde"];
const pctTxt = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")}%`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function alertasDeContas(ml: EntradaML[] | null, shopee: EntradaShopee[] | null, tiktok: EntradaTikTok[] | null): AlertaConta[] {
  const lista: AlertaConta[] = [];

  for (const c of ml ?? []) {
    const conta = c.nickname || c.ml_user_id;
    if (c.ml_error) {
      lista.push({ id: `ml-${c.ml_user_id}`, canal: "ml", conta, gravidade: "atencao", motivos: ["Sem acesso ao Mercado Livre: reconecte a conta"], href: "/dashboard/integracoes" });
      continue;
    }
    const nivel = c.level_id ? Number(c.level_id.split("_")[0]) : 0; // 1 vermelha ... 5 verde
    const motivos: string[] = [];
    let gravidade: Gravidade = "atencao";
    if (nivel >= 1 && nivel <= 3) {
      motivos.push(`Reputação ${NOME_NIVEL[nivel - 1]}`);
      if (nivel <= 2) gravidade = "grave";
      // Detalha o que está acima de 2% (mesma regra dos cartões de reputação)
      const r = c.metrics?.claims?.rate;
      const x = c.metrics?.cancellations?.rate;
      if (r != null && r > 0.02) motivos.push(`reclamações ${pctTxt(r)}`);
      if (x != null && x > 0.02) motivos.push(`cancelamentos ${pctTxt(x)}`);
    }
    if (motivos.length) lista.push({ id: `ml-${c.ml_user_id}`, canal: "ml", conta, gravidade, motivos, href: "/dashboard/mercadolivre" });
  }

  for (const s of shopee ?? []) {
    if (s.erro) continue; // a Shopee não liberou a leitura: aparece no cartão de reputação, não como alarme
    const motivos: string[] = [];
    let gravidade: Gravidade = "atencao";
    if (s.nota === 1) {
      motivos.push("Nota da loja: ruim");
      gravidade = "grave";
    } else if (s.nota === 2) motivos.push("Nota da loja: precisa melhorar");
    if ((s.penalidade ?? 0) > 0) motivos.push(plural(s.penalidade as number, "ponto de penalidade", "pontos de penalidade"));
    if ((s.falhas ?? 0) > 0) motivos.push(plural(s.falhas as number, "métrica fora da meta", "métricas fora da meta"));
    if (motivos.length) lista.push({ id: `shopee-${s.shop_id}`, canal: "shopee", conta: s.nome, gravidade, motivos, href: "/dashboard/integracoes" });
  }

  for (const t of tiktok ?? []) {
    if (t.erro) {
      lista.push({ id: `tiktok-${t.shop_id}`, canal: "tiktok", conta: t.nome, gravidade: "atencao", motivos: ["Não consegui ler a loja: reconecte em Integrações"], href: "/dashboard/integracoes" });
      continue;
    }
    const p = t.produtos;
    if (!p) continue;
    const motivos: string[] = [];
    let gravidade: Gravidade = "atencao";
    if ((p.congelados ?? 0) > 0) {
      motivos.push(plural(p.congelados as number, "produto congelado", "produtos congelados"));
      gravidade = "grave";
    }
    if ((p.desativados_tiktok ?? 0) > 0) {
      motivos.push(plural(p.desativados_tiktok as number, "produto desativado pela TikTok", "produtos desativados pela TikTok"));
      gravidade = "grave";
    }
    if ((p.reprovados ?? 0) > 0) motivos.push(plural(p.reprovados as number, "produto reprovado", "produtos reprovados"));
    if (motivos.length) lista.push({ id: `tiktok-${t.shop_id}`, canal: "tiktok", conta: t.nome, gravidade, motivos, href: "/dashboard/produtos" });
  }

  return lista.sort((a, b) => (a.gravidade === b.gravidade ? 0 : a.gravidade === "grave" ? -1 : 1));
}
