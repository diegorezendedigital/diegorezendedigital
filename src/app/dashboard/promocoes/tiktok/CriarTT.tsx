"use client";

import { useState, type ReactNode } from "react";

export type AbaTT = "criar" | "loja" | "relampago" | "afiliados" | "live" | "produtos" | "regras";

type IconeId = "live" | "cupomlive" | "produto" | "recompensa" | "criador" | "cupomcriador" | "raio" | "percent" | "brinde" | "cupom" | "novo" | "recorrente" | "frete" | "codigo" | "chat" | "combo" | "avaliacao";
type Cartao = { icone: IconeId; titulo: string; texto: string; destaque?: string; ir?: { aba: AbaTT; tipo?: string } };
type Grupo = { titulo: string; texto: string; cartoes: Cartao[] };

// Mesma tela “Promoções › Visão geral” do Seller Center: mesmos grupos, cartões e textos.
// Os cartões que já funcionam aqui abrem o fluxo com a trava de margem; os outros avisam que ainda são só do Seller Center.
const GRUPOS: Grupo[] = [
  {
    titulo: "Impulsione as vendas durante a LIVE",
    texto: "Transforme espectadores em clientes com promoções exclusivas de LIVE",
    cartoes: [
      { icone: "live", titulo: "Oferta relâmpago da LIVE", texto: "Ofereça ofertas exclusivas LIVE para incentivar a compra durante a transmissão.", destaque: "Aumente as vendas em até 1,36x em média" },
      { icone: "cupomlive", titulo: "Cupom de LIVE", texto: "Ofereça descontos a todos os usuários do TikTok." },
      { icone: "produto", titulo: "Desconto no produto", texto: "Defina ofertas diárias para gerar interesse e impulsionar o engajamento.", ir: { aba: "produtos", tipo: "DIRECT_DISCOUNT" } },
    ],
  },
  {
    titulo: "Colabore com criadores",
    texto: "Conecte-se com criadores que podem promover seus produtos para o público deles",
    cartoes: [
      { icone: "recompensa", titulo: "Recompensa da LIVE para Criadores", texto: "Conecte-se com criadores e gerencie a alocação de recompensas em LIVE.", destaque: "Aumente o engajamento de LIVE em até 60%" },
      { icone: "criador", titulo: "Oferta relâmpago do criador", texto: "Aumente sua base de clientes oferecendo Ofertas relâmpago a criadores.", destaque: "Aumente seu GMV em até 75%", ir: { aba: "afiliados" } },
      { icone: "cupomcriador", titulo: "Cupom exclusivo do criador", texto: "Cupons que podem ser resgatados por todos os canais do criador especificado." },
    ],
  },
  {
    titulo: "Configure promoções regulares",
    texto: "Conquiste a fidelidade do cliente por meio de promoções contínuas",
    cartoes: [
      { icone: "raio", titulo: "Oferta Relâmpago", texto: "Ofereça ofertas por tempo limitado para incentivar a compra.", destaque: "Confiado por 2,9 mil vendedores", ir: { aba: "produtos", tipo: "FLASHSALE" } },
      { icone: "percent", titulo: "Compre mais, economize mais", texto: "Ofereça ofertas combinadas de produtos com descontos progressivos.", destaque: "Aumente o tamanho do seu carrinho em até 40%" },
      { icone: "brinde", titulo: "Compra com brinde", texto: "Ofereça brindes para incentivar os clientes a comprar mais.", destaque: "Aumente as vendas em até 25% com presentes" },
      { icone: "cupom", titulo: "Cupom", texto: "Incentive os clientes a aumentar o valor total do pedido e impulsionar as vendas em geral." },
      { icone: "novo", titulo: "Cupom para novos clientes", texto: "Cupons disponíveis apenas para clientes que nunca compraram na sua loja." },
      { icone: "recorrente", titulo: "Cupom de cliente recorrente", texto: "Cupons disponíveis para clientes que fazem várias compras em sua loja." },
      { icone: "frete", titulo: "Desconto na taxa de envio", texto: "Ofereça incentivos de frete para aumentar as conversões e reduzir a taxa de abandono de carrinho." },
      { icone: "codigo", titulo: "Código promocional", texto: "Compartilhe códigos no TikTok e outras plataformas de mídia social para gerar tráfego e aumentar a conversão." },
      { icone: "chat", titulo: "Cupom do chat", texto: "Envie cupons exclusivos para os clientes por meio de mensagens de bate-papo." },
      { icone: "combo", titulo: "Combo promocional", texto: "Reúna vários itens em combos para aumentar o valor médio por pedido." },
      { icone: "avaliacao", titulo: "Cupom de avaliação", texto: "Incentive mais avaliações de alta qualidade oferecendo cupons de avaliação para os clientes." },
    ],
  },
];

const TEAL = "#009995";

// Ícones de traço simples (24x24), no mesmo estilo do Seller Center
const TRACOS: Record<IconeId, ReactNode> = {
  live: (<><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10v4h2M11 10v4M13 10l1.5 4L16 10" /></>),
  cupomlive: (<><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" /><path d="M10 9l4 6M10 15h.01M14 9h.01" /></>),
  produto: (<><path d="M6 3h12v18l-6-4-6 4z" /><path d="M10 8l4 4M10 12h.01M14 8h.01" /></>),
  recompensa: (<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16M10 14h4v3h-4z" /></>),
  criador: (<><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6M16 13l1.2 2.4 2.8.4-2 2 .5 2.8-2.5-1.3-2.5 1.3.5-2.8-2-2 2.8-.4z" /></>),
  cupomcriador: (<><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" /><path d="M12 9v6M9 12h6" /></>),
  raio: (<path d="M13 3L5 13h6l-1 8 8-10h-6z" />),
  percent: (<><circle cx="12" cy="12" r="9" /><path d="M9 15l6-6M9.5 9.5h.01M14.5 14.5h.01" /></>),
  brinde: (<><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v8h14v-8M12 8v12M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0" /></>),
  cupom: (<><path d="M12 3l9 9-9 9-9-9z" /><path d="M12 9v6M9 12h6" /></>),
  novo: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></>),
  recorrente: (<><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6M15 16a4 4 0 1 1 1.2 2.8M15 20v-3h3" /></>),
  frete: (<><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" /><circle cx="7" cy="17" r="1.8" /><circle cx="17" cy="17" r="1.8" /></>),
  codigo: (<><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1" /></>),
  chat: (<><path d="M4 5h16v11H9l-5 4z" /><path d="M8 10h8M8 13h5" /></>),
  combo: (<><rect x="4" y="8" width="12" height="12" rx="1.5" /><path d="M8 8V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-3" /></>),
  avaliacao: (<><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13 7l4 4" /></>),
};

function Icone({ id }: { id: IconeId }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "#e3f6f4" }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1b1b1b" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {TRACOS[id]}
      </svg>
    </span>
  );
}

function Polegar() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill={TEAL} aria-hidden>
      <path d="M2 10h4v11H2zM8 10l4-7c1.7 0 3 1.3 3 3v3h5a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H8z" />
    </svg>
  );
}

// Destaca os números do texto em negrito, como no Seller Center (“até 1,36x”, “60%”, “2,9 mil”)
function Destaque({ texto }: { texto: string }) {
  const partes = texto.split(/(\d[\d.,]*\s?(?:x|%|mil)?)/g);
  return (
    <>
      {partes.map((p, i) => (/^\d/.test(p) ? <b key={i} className="font-semibold">{p}</b> : <span key={i}>{p}</span>))}
    </>
  );
}

export default function CriarTT({ ir }: { ir: (aba: AbaTT, tipo?: string) => void }) {
  const [aviso, setAviso] = useState("");

  return (
    <div className="rounded-xl p-4 sm:p-6" style={{ background: "#f4f4f4", color: "#161823" }}>
      <h2 className="mb-5 text-[22px] font-medium leading-tight">Explore todas as ferramentas de promoção</h2>
      {aviso && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <span>{aviso}</span>
          <button type="button" aria-label="Fechar aviso" className="ml-3 text-amber-700" onClick={() => setAviso("")}>×</button>
        </div>
      )}
      <div className="space-y-5">
        {GRUPOS.map((g) => (
          <section key={g.titulo} className="rounded-lg bg-white p-4">
            <h3 className="text-[15px] font-medium">{g.titulo}</h3>
            <p className="mb-3 mt-1 text-[13px]" style={{ color: "#5b5d66" }}>{g.texto}</p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {g.cartoes.map((c) => (
                <button
                  key={c.titulo}
                  type="button"
                  onClick={() => (c.ir ? (setAviso(""), ir(c.ir.aba, c.ir.tipo)) : setAviso(`“${c.titulo}” ainda só dá para criar no Seller Center da TikTok Shop.`))}
                  className="flex min-h-[124px] flex-col rounded-lg border p-4 text-left transition-shadow hover:shadow-md"
                  style={{ borderColor: "#e4e4e4", background: c.destaque ? "linear-gradient(180deg,#ffffff 30%,#e6f7f5 100%)" : "#fff" }}
                >
                  <span className="flex items-center gap-3">
                    <Icone id={c.icone} />
                    <span className="text-[15px] font-medium leading-snug">{c.titulo}</span>
                  </span>
                  <span className={`mt-2 block text-[13px] leading-5 ${c.destaque ? "truncate" : ""}`} style={{ color: "#5b5d66" }}>{c.texto}</span>
                  {c.destaque && (
                    <span className="mt-auto flex items-center justify-center gap-1.5 pt-3 text-[13px]" style={{ color: TEAL }}>
                      <Polegar />
                      <span className="truncate"><Destaque texto={c.destaque} /></span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
