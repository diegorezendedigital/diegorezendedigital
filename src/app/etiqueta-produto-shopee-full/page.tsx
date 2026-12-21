import type { Metadata } from "next";
import Link from "next/link";
import ConversorProduto from "@/components/ConversorProduto";
import RodapeLegal from "@/components/RodapeLegal";
import MarcaCodigo from "@/components/MarcaCodigo";

const URL_PAGINA = "https://www.diegorezendedigital.com.br/etiqueta-produto-shopee-full";

export const metadata: Metadata = {
  title: "Etiqueta de produto Shopee Fulfillment com QR Code (PDF 60x40, rolo e A4) — grátis | Diego Rezende Digital",
  description:
    "Envie o PDF FBSIN (Shopee Picking List) e gere as etiquetas de produto da Shopee com QR Code, seller sku e título, em 60x40 mm, rolo 40x25 mm de 2 colunas ou A4. Grátis e sem cadastro.",
  alternates: { canonical: URL_PAGINA },
};

const PERGUNTAS = [
  {
    p: "O que vai na etiqueta?",
    r: "O título do produto com a variação, o QR Code do Shopee SKU ID e as linhas seller sku, barcode e whs skuid, como na etiqueta original da Shopee (Print Barcode). Cada etiqueta leva também, bem pequeno, o ID do envio e a numeração.",
  },
  {
    p: "Qual PDF eu envio?",
    r: "O Shopee Picking List do envio (arquivo FBSIN), com a tabela de SKUs. A ferramenta lê cada produto e a quantidade aprovada, que vira o número de etiquetas.",
  },
  {
    p: "Quais são os tamanhos?",
    r: "O tamanho original da Shopee (60 × 40 mm, uma por página), rolo térmico com 2 colunas de 40 × 25 mm e folha A4 com 18 etiquetas de 63,5 × 46,6 mm.",
  },
  {
    p: "Meu PDF fica salvo em algum lugar?",
    r: "Não. A leitura do PDF e a criação das etiquetas acontecem no seu navegador. O arquivo não é enviado para o nosso servidor nem para outro serviço.",
  },
];

const PASSOS = [
  { t: "Envie o PDF FBSIN", d: "Baixe o Shopee Picking List do envio e solte aqui." },
  { t: "Confira e escolha o tamanho", d: "Ajuste as quantidades e escolha 60x40, rolo 40x25 de 2 colunas ou A4." },
  { t: "Baixe e imprima", d: "Um PDF para cada produto, ou todos juntos em um .zip. Imprima em 100%." },
];

const DADOS_ESTRUTURADOS = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: PERGUNTAS.map((q) => ({
    "@type": "Question",
    name: q.p,
    acceptedAnswer: { "@type": "Answer", text: q.r },
  })),
};

export default function EtiquetaProdutoPage() {
  return (
    <main className="min-h-screen bg-paper font-body text-ink antialiased">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <Link href="/" className="font-display text-xl font-semibold tracking-tight">
            <MarcaCodigo className="mr-3 align-[-2px]" />Diego Rezende Digital
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/calculadora-gratis" className="hidden hover:underline sm:inline">
              Calculadora grátis
            </Link>
            <Link href="/conversor-zpl" className="hover:underline">
              Conversor ZPL
            </Link>
            <Link href="/login" className="rounded-[10px] border-[1.5px] border-ink px-4 py-2 transition-colors hover:bg-ink hover:text-paper">
              Entrar
            </Link>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-8 pt-12">
        <p className="mb-4 text-sm font-medium text-slate-500">Ferramenta gratuita</p>
        <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">
          Etiqueta ZPL do Mercado Livre para PDF
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink/70">
          Envie o PDF FBSIN do envio e baixe as etiquetas de produto da Shopee com QR Code, seller sku e título. Sem cadastro, e o arquivo não sai do seu navegador.
        </p>
      </section>

      <section className="mx-auto max-w-4xl px-6 pb-14">
        <ConversorProduto marca="shopee" />
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-6xl px-6 py-14">
          <h2 className="mb-8 font-display text-2xl font-semibold md:text-3xl">Como converter</h2>
          <ol className="grid gap-6 md:grid-cols-3">
            {PASSOS.map((s, i) => (
              <li key={s.t} className="rounded-2xl border border-line bg-white/60 p-6">
                <p className="mb-2 text-sm font-medium text-slate-500">Passo {i + 1}</p>
                <h3 className="mb-2 font-display text-lg font-medium">{s.t}</h3>
                <p className="leading-relaxed text-ink/70">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-4xl px-6 py-14">
          <h2 className="mb-8 font-display text-2xl font-semibold md:text-3xl">Perguntas frequentes</h2>
          <div className="space-y-3">
            {PERGUNTAS.map((q) => (
              <details key={q.p} className="group rounded-2xl border border-line bg-white/60 p-5">
                <summary className="cursor-pointer font-medium">{q.p}</summary>
                <p className="mt-3 leading-relaxed text-ink/70">{q.r}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-line bg-inkdeep text-paper">
        <div className="mx-auto max-w-6xl px-6 py-16 text-center">
          <h2 className="mb-3 font-display text-3xl font-semibold">Vende em marketplace?</h2>
          <p className="mx-auto mb-8 max-w-xl text-paper/70">
            Use também a calculadora de lucro grátis e veja quanto sobra de verdade em cada venda.
          </p>
          <Link
            href="/calculadora-gratis"
            className="inline-block rounded-[10px] bg-gold px-8 py-4 font-medium text-inkdeep transition-colors hover:bg-goldlight"
          >
            Abrir a calculadora
          </Link>
        </div>
      </section>

      <footer className="mx-auto max-w-6xl px-6 py-10 text-sm text-ink/50">
        © {new Date().getFullYear()} Diego Rezende Digital · Conteúdo gratuito para e-commerce.
        <RodapeLegal />
      </footer>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(DADOS_ESTRUTURADOS) }} />
    </main>
  );
}
