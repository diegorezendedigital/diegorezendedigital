import type { Metadata } from "next";
import Link from "next/link";
import ConversorZpl from "@/components/ConversorZpl";
import RodapeLegal from "@/components/RodapeLegal";
import MarcaCodigo from "@/components/MarcaCodigo";

const URL_PAGINA = "https://www.diegorezendedigital.com.br/etiqueta-zpl-magalu-para-pdf-volume";

export const metadata: Metadata = {
  title: "Etiqueta ZPL da Magalu para PDF 100x150 e A4 (volume do Full) — grátis | Diego Rezende Digital",
  description:
    "Converta a etiqueta ZPL de volume do agendamento do Full da Magalu (Magalu Entregas) em PDF 100x150 mm ou em folha A4 dividida por etiqueta. Grátis, sem cadastro, e o arquivo não sai do seu navegador.",
  alternates: { canonical: URL_PAGINA },
};

const PERGUNTAS = [
  {
    p: "O que é uma etiqueta ZPL?",
    r: "É o formato de texto que as impressoras térmicas Zebra, e as compatíveis, entendem. Em vez de uma imagem, o arquivo traz comandos (^XA, ^FO, ^BC...) que dizem onde desenhar cada texto, código de barras e QR Code. A Magalu entrega as etiquetas do agendamento do Full nesse formato.",
  },
  {
    p: "Meu arquivo fica salvo em algum lugar?",
    r: "Não. A conversão acontece inteira no seu navegador: o arquivo não é enviado para o nosso servidor nem para nenhum outro serviço, e nada fica guardado.",
  },
  {
    p: "O PDF fica igual ao que sairia na impressora?",
    r: "Os códigos de barras e QR Codes são gerados a partir dos dados da etiqueta e devem ler normalmente. Os textos usam uma fonte parecida com a da impressora, então pode haver pequenas diferenças de letra. Imprima uma etiqueta e teste a leitura antes de imprimir um lote.",
  },
  {
    p: "Quais códigos a ferramenta desenha?",
    r: "Code 128, Code 39, Interleaved 2 of 5, EAN-13, EAN-8, UPC-A e QR Code, além de textos, caixas, linhas, círculos e imagens. Códigos Data Matrix e PDF417 ainda não são desenhados: se a etiqueta tiver um, o lugar dele aparece marcado e a ferramenta avisa.",
  },
  {
    p: "Qual o tamanho do PDF?",
    r: "Você escolhe entre dois formatos. \"ZPL para etiqueta PDF 100x150 mm\" gera uma página de 100 × 150 mm para cada etiqueta, para a impressora térmica. \"ZPL para etiqueta PDF A4 dividida por cada etiqueta com 100x150\" gera folhas A4 divididas em 4 partes de 105 × 148,5 mm, com uma etiqueta em cada, para imprimir em impressora comum e recortar. Na folha A4 a etiqueta de 100 × 150 mm fica em cerca de 99% do tamanho real, só o que precisa para caber.",
  },
  {
    p: "A etiqueta da Magalu sai girada no 100x150?",
    r: "Não. No PDF 100x150 mm a etiqueta é montada em pé, do tamanho exato da página (10 × 15 cm), com os mesmos dados e o mesmo código de barras da Magalu, em letras maiores. Na folha A4 ela sai como a Magalu gera, deitada (10 × 5,6 cm), uma em cada parte da folha.",
  },
  {
    p: "Posso converter várias etiquetas de uma vez?",
    r: "Sim. Um arquivo pode ter várias etiquetas, e dá para enviar vários arquivos ou um .zip. Todas entram no mesmo PDF, na ordem em que aparecem.",
  },
];

const PASSOS = [
  { t: "Baixe o arquivo ZPL", d: "Pegue a etiqueta de volume do agendamento do Full da Magalu em ZPL (arquivo .txt ou .zip)." },
  { t: "Escolha o formato e solte o arquivo", d: "O PDF fica pronto em segundos, com uma prévia de cada etiqueta." },
  { t: "Baixe o PDF e imprima", d: "O PDF 100x150 mm vai para a impressora térmica. O PDF A4 vai para uma impressora comum: imprima e recorte cada etiqueta." },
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

export default function EtiquetaZplMagaluPage() {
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
          Etiqueta ZPL da Magalu para PDF
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink/70">
          Converta a etiqueta de volume (caixa) do agendamento do Full da Magalu em PDF 100x150 mm ou em folha A4 dividida por etiqueta. No 100x150
          a etiqueta é montada em pé, do tamanho exato da página, com os mesmos dados e o mesmo código de barras. Sem cadastro, e o arquivo não sai do seu navegador.
        </p>
      </section>

      <section className="mx-auto max-w-4xl px-6 pb-14">
        <ConversorZpl alturaSemLLmm={56} semGirar volumeMagalu />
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
