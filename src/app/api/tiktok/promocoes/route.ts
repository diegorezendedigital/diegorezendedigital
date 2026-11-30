import { NextResponse } from "next/server";
import { exigirAba, userFromRequest } from "@/lib/server/supabase-admin";
import { tokenTikTok } from "@/lib/server/tiktok";
import {
  atividadesTT,
  atividadesVivasTT,
  carregarContexto,
  criarPromocaoTT,
  duplicarPromocaoTT,
  repetirPromocaoTT,
  ehTipoPromo,
  encerrarPromocaoTT,
  ocupadosNoPeriodo,
  planejarItens,
  skusDosProdutos,
  type AtividadeTT,
  type ModoDesconto,
  type Ocupados,
} from "@/lib/server/tiktok-promocoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ENCERRADA = /^(EXPIRED|DEACTIVATED|ENDED|CANCELL?ED|CLOSED)/i;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Promoções da loja na TikTok Shop (desconto de produto, preço fixo e oferta relâmpago). Só leitura.
// periodo=ativas traz as que estão acontecendo e as programadas; periodo=encerradas traz as que já acabaram.
export async function GET(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const url = new URL(req.url);
  const shopId = url.searchParams.get("shop_id") ?? "";
  const encerradas = url.searchParams.get("periodo") === "encerradas";
  if (!shopId) return NextResponse.json({ error: "Informe a loja" }, { status: 400 });
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return NextResponse.json({ error: "Conecte sua loja da TikTok Shop primeiro (Integrações)" }, { status: 400 });

  const erros: Record<string, string> = {};
  const todas: AtividadeTT[] = [];
  let amostra: Record<string, unknown> | null = null;
  try {
    const r = await atividadesTT(ac);
    todas.push(...r.lista);
    amostra = r.amostra;
  } catch (e) {
    // Se a busca geral não for aceita, tenta um status por vez
    erros.todas = msg(e);
    for (const st of ["ONGOING", "NOT_START", "DRAFT", "EXPIRED", "DEACTIVATED"]) {
      try {
        const r = await atividadesTT(ac, st);
        todas.push(...r.lista);
        amostra = amostra ?? r.amostra;
      } catch (e2) {
        erros[st] = msg(e2);
      }
    }
  }

  const agora = Math.floor(Date.now() / 1000);
  const acabou = (a: AtividadeTT) => ENCERRADA.test(a.status) || (a.fim > 0 && a.fim < agora && !/^ONGOING/i.test(a.status));
  const unicas = Array.from(new Map(todas.map((a) => [a.id, a])).values());
  const ativas = unicas.filter((a) => !acabou(a)).sort((a, b) => a.inicio - b.inicio);
  const fim = unicas.filter(acabou).sort((a, b) => b.fim - a.fim);
  return NextResponse.json({
    atividades: encerradas ? fim : ativas,
    contagem: { ativas: ativas.length, encerradas: fim.length },
    erros,
    amostra,
  });
}

const erro = (e: unknown, status = 400) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
const MAX_SKUS = 300;
const MAX_PRODUTOS = 120;

// POST { acao: "planejar", shop_id, itens: [{produto_id, sku_id}], tipo, modo: {modo: "maximo", teto} | {modo: "fixo", desconto}, inicio?, duracao_horas? }
//   → só calcula: lê o preço de agora na TikTok e diz quais SKUs entram (margem mínima mantida) e quais ficam de fora. Nada é criado.
// POST { acao: "criar", ...o mesmo, titulo, confirmar: true } → refaz o cálculo e cria a promoção na TikTok só com os SKUs aprovados
// POST { acao: "encerrar", shop_id, id } → encerra a promoção (os produtos voltam ao preço normal)
// POST { acao: "duplicar", shop_id, id, criar?: boolean, confirmar?: true, inicio? } → refaz a promoção no próximo período com a trava de margem (sem criar: só mostra o que entraria)
export async function POST(req: Request) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  {
    const semAcesso = exigirAba(user, ["promo_tiktok"]);
    if (semAcesso) return semAcesso;
  }
  const b = await req.json().catch(() => ({}));
  const shopId = String(b.shop_id ?? "");
  if (!shopId) return erro("Informe a loja");
  const ac = await tokenTikTok(user.id, shopId);
  if (!ac) return erro("Conecte sua loja da TikTok Shop primeiro (Integrações)");

  try {
    if (b.acao === "encerrar") {
      const id = String(b.id ?? "");
      if (!id) return erro("Informe a promoção");
      await encerrarPromocaoTT(ac, id);
      return NextResponse.json({ ok: true });
    }
    if (b.acao === "duplicar") {
      const id = String(b.id ?? "");
      if (!id) return erro("Informe a promoção");
      const criar = b.criar === true;
      if (criar && b.confirmar !== true) return erro("Confirme a criação da promoção");
      const ini = Math.floor(Number(b.inicio));
      return NextResponse.json(await duplicarPromocaoTT(ac, user.id, shopId, id, { inicio: ini > 0 ? ini : undefined, criar, dias: Math.floor(Number(b.dias)) || undefined }));
    }
    if (b.acao === "repetir") {
      const id = String(b.id ?? "");
      if (!id) return erro("Informe a promoção");
      if (b.confirmar !== true) return erro("Confirme a criação das promoções");
      return NextResponse.json(await repetirPromocaoTT(ac, user.id, shopId, id, Math.floor(Number(b.vezes)) || 1, Math.floor(Number(b.dias)) || undefined, Array.isArray(b.ajustar) ? b.ajustar.map(String).slice(0, 500) : [], Math.floor(Number(b.inicio)) > 0 ? Math.floor(Number(b.inicio)) : undefined, Math.floor(Number(b.alvo_fim)) > 0 ? Math.floor(Number(b.alvo_fim)) : undefined, Math.floor(Number(b.cobrir_dias)) || undefined, b.exato === true));
    }
    if (b.acao !== "planejar" && b.acao !== "criar") return erro("Ação desconhecida");

    const tipo = b.tipo ?? "DIRECT_DISCOUNT";
    if (!ehTipoPromo(tipo)) return erro("Tipo de promoção inválido");
    const itens: { produto_id: string; sku_id: string }[] = (Array.isArray(b.itens) ? b.itens : [])
      .map((i: Record<string, unknown>) => ({ produto_id: String(i?.produto_id ?? ""), sku_id: String(i?.sku_id ?? "") }))
      .filter((i: { produto_id: string; sku_id: string }) => i.produto_id && i.sku_id);
    if (!itens.length) return erro("Escolha pelo menos um produto");
    if (itens.length > MAX_SKUS) return erro(`Escolha no máximo ${MAX_SKUS} SKUs por promoção`);
    const produtoIds = Array.from(new Set(itens.map((i) => i.produto_id)));
    if (produtoIds.length > MAX_PRODUTOS) return erro(`Escolha no máximo ${MAX_PRODUTOS} produtos por vez`);

    const m = (b.modo ?? {}) as Record<string, unknown>;
    let modo: ModoDesconto;
    if (m.modo === "fixo") {
      const d = Math.round(Number(m.desconto));
      if (!(d >= 1 && d <= 90)) return erro("O desconto precisa estar entre 1% e 90%");
      modo = { modo: "fixo", desconto: d };
    } else {
      const teto = Math.floor(Number(m.teto));
      if (!(teto >= 1 && teto <= 90)) return erro("O teto de desconto precisa estar entre 1% e 90%");
      modo = { modo: "maximo", teto };
    }

    // Período (segundos desde 1970)
    const agora = Math.floor(Date.now() / 1000);
    const inicio = Math.floor(Number(b.inicio)) > 0 ? Math.floor(Number(b.inicio)) : agora + 600;
    const horas = Number(b.duracao_horas);
    const fim = Math.floor(Number(b.fim)) > 0 ? Math.floor(Number(b.fim)) : inicio + Math.round(horas > 0 ? horas : 24) * 3600;
    if (b.acao === "criar") {
      if (inicio < agora + 300) return erro("O início precisa ser pelo menos 5 minutos à frente do horário atual");
      if (fim - inicio < 900) return erro("A promoção precisa durar pelo menos 15 minutos");
      if (fim - inicio > 30 * 24 * 3600) return erro("A TikTok aceita promoção de no máximo 30 dias");
      if (b.confirmar !== true) return erro("Confirme a criação da promoção");
    }

    // Preço e estoque de agora, direto da TikTok
    const lidos = await skusDosProdutos(ac, produtoIds, new Set(itens.map((i) => i.sku_id)));
    if (!lidos.skus.length) return erro(lidos.erros[0] ?? "Nenhum dos produtos escolhidos foi encontrado na TikTok");
    const ctx = await carregarContexto(user.id, shopId, lidos.skus);
    let ocupados: Ocupados | undefined;
    let avisoOcupados = "";
    try {
      ocupados = await ocupadosNoPeriodo(ac, await atividadesVivasTT(ac), inicio, fim, tipo);
    } catch (e) {
      avisoOcupados = `Não deu para conferir se os produtos já estão em outra promoção (${e instanceof Error ? e.message : String(e)}). A TikTok vai recusar o que estiver.`;
    }
    const plano = planejarItens(lidos.skus, ctx, modo, tipo, ocupados);
    const entram = plano.filter((i) => i.ok).length;
    const base = { plano, entram, fora: plano.length - entram, inicio, fim, erros: lidos.erros, aviso: avisoOcupados };
    if (b.acao === "planejar") return NextResponse.json(base);

    if (!entram) return erro("Nenhum dos produtos escolhidos passou na margem mínima: nada foi criado.");
    const titulo = String(b.titulo ?? "").trim().slice(0, 50);
    if (!titulo) return erro("Dê um nome para a promoção");
    const c = await criarPromocaoTT(ac, { titulo, tipo, inicio, fim }, plano);
    return NextResponse.json({ ...base, criada: { id: c.activity_id, itens: c.enviados, erros: c.erros } });
  } catch (e) {
    return erro(e, 502);
  }
}
