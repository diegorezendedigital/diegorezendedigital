import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { baixarFoto, fotoPermitida } from "@/lib/server/fotos-anuncio";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Uma foto do anúncio, passada pelo servidor: o navegador não pode ler a imagem direto da CDN do marketplace
// para montar o PDF. body: { url } → a imagem. Só CDNs de imagem conhecidas, por https.
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  { const semAcesso = exigirAba(user, ["calculadora"]); if (semAcesso) return semAcesso; }
  const body = await req.json().catch(() => ({}));
  const url = String(body.url ?? "").trim().slice(0, 2000);
  if (!fotoPermitida(url)) return NextResponse.json({ error: "Este endereço de foto não é de um marketplace conhecido." }, { status: 400 });
  const f = await baixarFoto(url);
  if (!f) return NextResponse.json({ error: "Não deu para baixar esta foto." }, { status: 404 });
  return new NextResponse(f.dados, { headers: { "Content-Type": f.tipo, "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff" } });
}
