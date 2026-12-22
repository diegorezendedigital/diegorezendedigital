import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { afiliadosAms, produtosAms } from "@/lib/server/ams-shopee";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Só leitura: afiliados (ranking) e produtos da campanha aberta da Shopee (AMS).
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const semAcesso = exigirAba(user, ["afiliados_tiktok"]);
  if (semAcesso) return semAcesso;
  const q = new URL(req.url).searchParams;
  const loja = q.get("loja") ?? "";
  const visao = q.get("visao") ?? "";
  const dias = q.get("dias") === "7" ? 7 : 30;
  if (!loja) return NextResponse.json({ error: "Informe a loja da Shopee" }, { status: 400 });
  try {
    if (visao === "afiliados") return NextResponse.json(await afiliadosAms(user.id, loja, dias));
    if (visao === "produtos") return NextResponse.json(await produtosAms(user.id, loja));
    return NextResponse.json({ error: "Visão inválida" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
