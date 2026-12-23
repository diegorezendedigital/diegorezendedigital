import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { diaNoFuso } from "@/lib/ads-tiktok";
import { listConnections } from "@/lib/server/ml";
import { resumoMl } from "@/lib/server/ads-ml";
import { resumoShopee } from "@/lib/server/ads-shopee";
import { montarResumo } from "@/lib/server/tiktok-ads";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Soma = { gasto: number; receita: number; contas: number; sem_leitura: number };
type Resposta = { mes: string; mercado_livre: Soma; shopee: Soma; tiktok_shop: Soma };

const vazio = (): Soma => ({ gasto: 0, receita: 0, contas: 0, sem_leitura: 0 });

// Gasto em anúncios do mês corrente (até hoje), somado por marketplace. Só leitura.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["ads_tiktok"]);
  if (semAcesso) return semAcesso;

  const hoje = diaNoFuso("America/Sao_Paulo");
  const mes = hoje.slice(0, 7);
  const admin = supabaseAdmin();
  const [ml, sp, ads] = await Promise.all([
    listConnections(user.id).catch(() => []),
    admin.from("shopee_connections").select("shop_id").eq("store_id", user.id),
    admin.from("tiktok_ads_conexoes").select("advertiser_id").eq("store_id", user.id),
  ]);

  const resultado: Resposta = { mes, mercado_livre: vazio(), shopee: vazio(), tiktok_shop: vazio() };

  const tarefas: Promise<void>[] = [];
  for (const c of ml) {
    tarefas.push(
      resumoMl(user.id, c.ml_user_id, "mes", hoje)
        .then((r) => {
          resultado.mercado_livre.contas += 1;
          if (!r.mes) resultado.mercado_livre.sem_leitura += 1;
          resultado.mercado_livre.gasto += r.mes?.gasto ?? 0;
          resultado.mercado_livre.receita += r.mes?.receita ?? 0;
        })
        .catch(() => {
          resultado.mercado_livre.contas += 1;
          resultado.mercado_livre.sem_leitura += 1;
        })
    );
  }
  for (const c of (sp.data ?? []) as { shop_id: string | number }[]) {
    tarefas.push(
      resumoShopee(user.id, String(c.shop_id), "mes", hoje)
        .then((r) => {
          resultado.shopee.contas += 1;
          if (!r.mes) resultado.shopee.sem_leitura += 1;
          resultado.shopee.gasto += r.mes?.gasto ?? 0;
          resultado.shopee.receita += r.mes?.receita ?? 0;
        })
        .catch(() => {
          resultado.shopee.contas += 1;
          resultado.shopee.sem_leitura += 1;
        })
    );
  }
  for (const c of (ads.data ?? []) as { advertiser_id: string }[]) {
    tarefas.push(
      montarResumo(user.id, c.advertiser_id, "mes")
        .then((r) => {
          resultado.tiktok_shop.contas += 1;
          if (!r.totaisPeriodo) resultado.tiktok_shop.sem_leitura += 1;
          resultado.tiktok_shop.gasto += r.totaisPeriodo?.gasto ?? 0;
          resultado.tiktok_shop.receita += r.totaisPeriodo?.receita ?? 0;
        })
        .catch(() => {
          resultado.tiktok_shop.contas += 1;
          resultado.tiktok_shop.sem_leitura += 1;
        })
    );
  }
  await Promise.all(tarefas);
  return NextResponse.json(resultado);
}
