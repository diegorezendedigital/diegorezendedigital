import type { Metadata } from "next";
import Link from "next/link";
import ConversorProduto from "@/components/ConversorProduto";
import RodapeLegal from "@/components/RodapeLegal";
import MarcaCodigo from "@/components/MarcaCodigo";

const URL_PAGINA = "https://www.diegorezendedigital.com.br/etiqueta-produto-mercado-livre-full";

export const metadata: Metadata = {
  title: "Etiqueta de produto do Mercado Livre Full com código de barras (PDF A4 e rolo) — grátis | Diego Rezende Digital",
  description:
    "Leia o PDF do envio do Full e gere as etiquetas de produto com código de barras do Código ML, SKU e título, em PDF A4 com 18 por folha ou rolo 2 colunas 40x25 mm. Grátis e sem cadastro.",
  alternates: { canonical: URL_PAGINA },
};

const PERGUNTAS = [
  {
    p: "Qual código de barras vai na etiqueta?",
    r: "O Código ML do produto (por exemplo SJTD95770), em Code 128, com o código escrito embaixo, o SKU e o título do anúncio. É o código que o Mercado Livre pede para identificar o produto no Full.",
  },
  {
    p: "Preciso etiquetar todos os produtos do envio?",
    r: "Só os que estão com \"Etiquetagem obrigatória\" na coluna Identificação do PDF. Produtos com \"Código universal\" já se identificam pelo código de barras da embalagem e vêm desmarcados, mas você pode marcá-los se quiser etiquetar mesmo assim.",
  },
  {
    p: "Meu PDF fica salvo em algum lugar?",
    r: "Não. A leitura do PDF e a criação das etiquetas acontecem no seu navegador. O arquivo não é enviado para o nosso servidor nem para outro serviço.",
  },
  {
    p: "Quais são os tamanhos?",
    r: "Folha A4 com 18 etiquetas de 63,5 × 46,6 mm (3 colunas por 6 linhas) e rolo térmico com 2 colunas de 40 × 25 mm. Se o seu papel for diferente, use os ajustes de impressão para mover as etiquetas e mudar a largura do rolo.",
  },
  {
    p: "O PDF não leu os produtos. E agora?",
    r: "Use o botão \"Adicionar produto\" e digite o Código ML, o SKU, o título e a quantidade. Se quiser, mande o PDF para a gente melhorar a leitura.",
  },
];

const PASSOS = [
  { t: "Envie o PDF do envio", d: "Baixe no Mercado Livre a lista de produtos e instruções de preparação do seu envio para o Full e solte aqui." },
  { t: "Confira e escolha o papel", d: "Ajuste as quantidades, marque o que vai etiquetar e escolha folha A4 com 18 etiquetas ou rolo térmico de 2 colunas." },
  { t: "Baixe o PDF e imprima", d: "Imprima em 100% e cole a etiqueta no maior lado da embalagem de cada unidade." },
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
          Envie o PDF do seu envio para o Full e baixe as etiquetas de produto com código de barras, SKU e título, em folha A4
          (18 por folha) ou em rolo térmico de 2 colunas. Sem cadastro, e o arquivo não sai do seu navegador.
          Precisa da etiqueta de volume?{" "}
          <Link href="/etiqueta-zpl-mercado-livre-para-pdf-volume" className="underline">Converta o ZPL em PDF</Link>.
        </p>
      </section>

      <section className="mx-auto max-w-4xl px-6 pb-14">
        <ConversorProduto />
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
