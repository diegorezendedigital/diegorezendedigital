import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { fotosDoAnuncio } from "@/lib/server/fotos-anuncio";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Fotos de um anúncio pelo link, para o PDF da calculadora. body: { url } → { titulo, fotos: string[], origem }
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  { const semAcesso = exigirAba(user, ["calculadora"]); if (semAcesso) return semAcesso; }
  const body = await req.json().catch(() => ({}));
  const url = String(body.url ?? "").trim().slice(0, 2000);
  if (!url) return NextResponse.json({ error: "Cole o link do anúncio." }, { status: 400 });
  try {
    const r = await fotosDoAnuncio(user.id, url);
    if (!r.ok) return NextResponse.json({ error: r.mensagem }, { status: 404 });
    return NextResponse.json(r.dados);
  } catch (e) {
    console.error("calculadora: fotos do anúncio", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Não deu para buscar as fotos agora. Tente de novo ou envie as fotos do computador." }, { status: 502 });
  }
}
