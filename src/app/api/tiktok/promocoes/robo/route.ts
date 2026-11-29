import { NextResponse } from "next/server";
import { exigirAba, supabaseAdmin, userFromRequest } from "@/lib/server/supabase-admin";
import { ehTipoPromo, executarRegraTT, type RegraTT } from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const erro = (e: unknown, status = 400) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
const falta = (m: string) => /tiktok_promo_rules|schema cache|does not exist/i.test(m);

// Regras do robô de promoções automáticas da loja
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const shopId = new URL(req.url).searchParams.get("shop_id") ?? "";
  const { data, error } = await supabaseAdmin().from("tiktok_promo_rules").select("*").eq("store_id", user.id).eq("shop_id", shopId).order("created_at");
  if (error) return NextResponse.json({ regras: [], precisaSQL: falta(error.message), error: falta(error.message) ? undefined : error.message });
  return NextResponse.json({ regras: data ?? [] });
}

// POST { acao: "salvar", regra }          → cria ou altera a regra
// POST { acao: "rodar", id, simular? }    → roda agora (simular = só calcula, sem criar nada na TikTok)
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const b = await req.json().catch(() => ({}));
  const admin = supabaseAdmin();
  try {
    if (b.acao === "rodar") {
      const { data, error } = await admin.from("tiktok_promo_rules").select("*").eq("id", b.id).eq("store_id", user.id).maybeSingle();
      if (error) return erro(falta(error.message) ? "Rode o SQL do robô de promoções no Supabase antes." : error.message);
      if (!data) return erro("Regra não encontrada");
      return NextResponse.json({ resultado: await executarRegraTT(data as RegraTT, { simular: b.simular === true }) });
    }
    const r = b.regra ?? {};
    const shopId = String(r.shop_id ?? "");
    if (!shopId) return erro("Informe a loja");
    const tipo = r.tipo ?? "DIRECT_DISCOUNT";
    if (!ehTipoPromo(tipo)) return erro("Tipo de promoção inválido");
    const teto = Math.floor(Number(r.desconto_teto));
    if (!(teto >= 1 && teto <= 90)) return erro("O teto de desconto precisa estar entre 1% e 90%");
    const campos = {
      store_id: user.id,
      shop_id: shopId,
      nome: String(r.nome || "Promoção automática").trim().slice(0, 22) || "Promoção automática",
      tipo,
      desconto_teto: teto,
      duracao_horas: Math.min(Math.max(Math.round(Number(r.duracao_horas) || 24), 1), 720),
      so_promo_auto: r.so_promo_auto !== false,
      ativo: r.ativo === true,
    };
    const q = r.id
      ? admin.from("tiktok_promo_rules").update(campos).eq("id", r.id).eq("store_id", user.id).select().single()
      : admin.from("tiktok_promo_rules").insert(campos).select().single();
    const { data, error } = await q;
    if (error) return erro(falta(error.message) ? "Rode o SQL do robô de promoções no Supabase antes de criar a regra." : error.message);
    return NextResponse.json({ regra: data });
  } catch (e) {
    return erro(e, 500);
  }
}

export async function DELETE(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const id = new URL(req.url).searchParams.get("id");
  const { error } = await supabaseAdmin().from("tiktok_promo_rules").delete().eq("id", id).eq("store_id", user.id);
  if (error) return erro(error.message);
  return NextResponse.json({ ok: true });
}
