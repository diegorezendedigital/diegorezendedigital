import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok, ttsRequest } from "@/lib/server/tiktok";
import { detalhesPedidosTT, listarPedidosTT, type PedidoTT } from "@/lib/server/tiktok-pedidos";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Sondagem (só leitura): procura, nos pedidos de amostra da TikTok Shop, qualquer campo ligado à nota fiscal (chave de acesso, número, valor).
// Devolve os NOMES dos campos de cada pedido (sem dados do comprador) e o valor só dos campos que parecem de nota fiscal.
const PADRAO_NOTA = /invoice|nfe|nf_e|fiscal|access_?key|chave|danfe|tax_?(id|number|code)|document|receipt/i;

type Achado = { caminho: string; valor: string };
function varrer(v: unknown, caminho: string, caminhos: Set<string>, achados: Achado[], nivel = 0) {
  if (nivel > 8 || v === null || v === undefined) return;
  if (Array.isArray(v)) {
    v.slice(0, 3).forEach((x) => varrer(x, `${caminho}[]`, caminhos, achados, nivel + 1));
    return;
  }
  if (typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const c = caminho ? `${caminho}.${k}` : k;
      caminhos.add(c);
      if (PADRAO_NOTA.test(k) && achados.length < 40) achados.push({ caminho: c, valor: typeof x === "object" ? JSON.stringify(x).slice(0, 300) : String(x).slice(0, 300) });
      varrer(x, c, caminhos, achados, nivel + 1);
    }
  }
}

export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["pedidos", "integracoes"]);
    if (semAcesso) return semAcesso;
  }
  const body = await req.json().catch(() => ({}));
  const shopId = String(body.shop_id ?? "");
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  const dias = Math.min(Math.max(Number(body.days) || 30, 1), 90);
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte a loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });
  try {
    const agora = Math.floor(Date.now() / 1000);
    const lidos: PedidoTT[] = [];
    let pageToken = "";
    for (let i = 0; i < 6; i++) {
      const r = await listarPedidosTT(ac.token, ac.cipher, { de: agora - dias * 86400, campo: "create_time", pageToken, pageSize: 50 });
      lidos.push(...r.pedidos);
      pageToken = r.proximo;
      if (!pageToken) break;
    }
    const campoNaLista = lidos.some((p) => p.is_sample_order !== undefined);
    let amostras = lidos.filter((p) => p.is_sample_order);
    let detalhados = 0;
    if (amostras.length === 0) {
      // A lista pode não trazer o campo: confere o detalhe dos 150 pedidos mais recentes
      const ids = lidos.slice(-150).map((p) => p.id);
      const det = await detalhesPedidosTT(ac.token, ac.cipher, ids);
      detalhados = det.length;
      amostras = det.filter((p) => p.is_sample_order);
    }
    const saida = [];
    for (const p of amostras.slice(0, 3)) {
      const det = (await detalhesPedidosTT(ac.token, ac.cipher, [p.id]))[0] ?? p;
      const caminhos = new Set<string>();
      const achados: Achado[] = [];
      varrer(det, "", caminhos, achados);
      const pacotes = ((det as unknown as { packages?: { id?: string }[] }).packages ?? []).map((x) => String(x.id ?? "")).filter(Boolean);
      let pacote: { id: string; caminhos: string[]; achados: Achado[]; erro?: string } | null = null;
      if (pacotes[0]) {
        try {
          const d = await ttsRequest<Record<string, unknown>>("GET", `/fulfillment/202309/packages/${encodeURIComponent(pacotes[0])}`, ac.token, { shopCipher: ac.cipher });
          const cp = new Set<string>();
          const ap: Achado[] = [];
          varrer(d, "", cp, ap);
          pacote = { id: pacotes[0], caminhos: Array.from(cp).slice(0, 120), achados: ap };
        } catch (e) {
          pacote = { id: pacotes[0], caminhos: [], achados: [], erro: e instanceof Error ? e.message : String(e) };
        }
      }
      saida.push({ id: p.id, status: p.status ?? "", criado_em: p.create_time ? new Date(p.create_time * 1000).toISOString() : "", campos_do_pedido: Array.from(caminhos).slice(0, 200), achados_no_pedido: achados, pacote });
    }
    return NextResponse.json({ dias, pedidos_lidos: lidos.length, campo_is_sample_na_lista: campoNaLista, detalhados_para_conferir: detalhados, amostras_encontradas: amostras.length, amostras: saida });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
