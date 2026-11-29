"use client";

export type AbaTT = "criar" | "loja" | "relampago" | "afiliados" | "live" | "produtos" | "regras";

type Cartao = { titulo: string; texto: string; ir?: { aba: AbaTT; tipo?: string }; nota?: string };
type Grupo = { titulo: string; texto: string; cartoes: Cartao[] };

// Mesmos grupos da tela “Promoções” do Seller Center. O que já dá para criar daqui abre o fluxo; o resto ainda é só no Seller Center.
const GRUPOS: Grupo[] = [
  {
    titulo: "Impulsione as vendas durante a LIVE",
    texto: "Promoções exclusivas de LIVE",
    cartoes: [
      { titulo: "Oferta relâmpago da LIVE", texto: "Ofertas exclusivas durante a sua LIVE." },
      { titulo: "Cupom de LIVE", texto: "Descontos para os usuários do TikTok." },
    ],
  },
  {
    titulo: "Colabore com criadores",
    texto: "Afiliados que promovem seus produtos",
    cartoes: [
      { titulo: "Oferta relâmpago do criador", texto: "Veja as ofertas dos afiliados, as que estão encerrando e duplique com a trava de margem.", ir: { aba: "afiliados" } },
      { titulo: "Recompensa da LIVE para criadores", texto: "Alocação de recompensas para criadores em LIVE." },
      { titulo: "Cupom exclusivo do criador", texto: "Cupons para o canal de um criador específico." },
    ],
  },
  {
    titulo: "Configure promoções regulares",
    texto: "Promoções contínuas da loja",
    cartoes: [
      { titulo: "Desconto no produto", texto: "Desconto em % sobre o preço, com a margem mínima de cada SKU garantida.", ir: { aba: "produtos", tipo: "DIRECT_DISCOUNT" } },
      { titulo: "Preço fixo (preço base riscado)", texto: "Define o preço de venda por SKU; vale por um período longo.", ir: { aba: "produtos", tipo: "FIXED_PRICE" } },
      { titulo: "Oferta Relâmpago", texto: "Preço por tempo limitado, com estoque separado.", ir: { aba: "produtos", tipo: "FLASHSALE" } },
      { titulo: "Compre mais, economize mais", texto: "Ofertas combinadas de produtos." },
      { titulo: "Compra com brinde", texto: "Brindes para incentivar a compra." },
      { titulo: "Cupom", texto: "Cupons para aumentar o valor do pedido." },
      { titulo: "Desconto na taxa de envio", texto: "Incentivos de frete." },
      { titulo: "Combo promocional", texto: "Vários itens em combo." },
    ],
  },
];

export default function CriarTT({ ir }: { ir: (aba: AbaTT, tipo?: string) => void }) {
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-slate-600">
        Escolha o tipo de promoção, como no Seller Center. Os cartões com seta já funcionam aqui e sempre passam pela trava de margem; os outros ainda só dá para criar no Seller Center.
      </p>
      {GRUPOS.map((g) => (
        <section key={g.titulo} className="space-y-3">
          <div>
            <h2 className="font-semibold">{g.titulo}</h2>
            <p className="text-xs text-slate-500">{g.texto}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {g.cartoes.map((c) => {
              const alvo = c.ir;
              return (
                <button
                  key={c.titulo}
                  type="button"
                  disabled={!alvo}
                  onClick={() => alvo && ir(alvo.aba, alvo.tipo)}
                  className={`rounded-xl border p-4 text-left ${alvo ? "border-slate-200 bg-white shadow-sm hover:border-brand" : "cursor-default border-slate-100 bg-slate-50 text-slate-400"}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={`font-medium ${alvo ? "text-slate-900" : ""}`}>{c.titulo}</span>
                    {alvo ? <span aria-hidden className="text-brand">→</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">Só no Seller Center</span>}
                  </span>
                  <span className="mt-1 block text-xs">{c.texto}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
