import type { Metadata } from "next";
import Link from "next/link";
import LogoMarketplace from "@/components/LogoMarketplace";
import RodapeLegal from "@/components/RodapeLegal";
import MarcaCodigo from "@/components/MarcaCodigo";

const URL_PAGINA = "https://www.diegorezendedigital.com.br/conversor-zpl";

export const metadata: Metadata = {
  title: "Etiquetas do Full por marketplace: Mercado Livre, Shopee, Amazon e Magalu — grátis | Diego Rezende Digital",
  description:
    "Escolha o marketplace e gere as etiquetas do Full em PDF: volume (conversor de ZPL) e produto com código de barras. Mercado Livre disponível; Shopee, Amazon e Magalu em breve.",
  alternates: { canonical: URL_PAGINA },
};

const MARKETPLACES = [
  {
    nome: "Mercado Livre",
    links: [
      { t: "Etiqueta de volume", d: "Converta o ZPL em PDF 100x150 mm ou A4.", href: "/etiqueta-zpl-mercado-livre-para-pdf-volume" },
      { t: "Etiqueta de produto", d: "Leia o PDF do envio e gere o código de barras de cada produto.", href: "/etiqueta-produto-mercado-livre-full" },
    ],
  },
  {
    nome: "Shopee",
    links: [
      { t: "Etiqueta de volume (caixa)", d: "Converta o ZPL da etiqueta da caixa em PDF 100x150 mm ou A4.", href: "/etiqueta-zpl-shopee-para-pdf-volume" },
      { t: "Etiqueta de produto", d: "Leia o PDF FBSIN e gere a etiqueta com QR Code de cada produto.", href: "/etiqueta-produto-shopee-full" },
    ],
  },
  { nome: "Amazon", links: [] },
  {
    nome: "Magalu",
    links: [
      { t: "Etiqueta de volume", d: "Converta o ZPL da etiqueta de volume do agendamento em PDF 100x150 mm ou A4.", href: "/etiqueta-zpl-magalu-para-pdf-volume" },
      { t: "Etiqueta de produto", d: "Envie o ZPL das etiquetas de produto e gere o PDF com o código FULL- de cada produto.", href: "/etiqueta-produto-magalu-full" },
    ],
  },
];

export default function ConversorZplHub() {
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
            <Link href="/conversor-zpl" className="font-medium underline">
              Conversor ZPL
            </Link>
            <Link href="/login" className="rounded-[10px] border-[1.5px] border-ink px-4 py-2 transition-colors hover:bg-ink hover:text-paper">
              Entrar
            </Link>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-8 pt-12">
        <p className="mb-4 text-sm font-medium text-slate-500">Ferramentas gratuitas</p>
        <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight md:text-5xl">Etiquetas do Full</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink/70">
          Escolha o marketplace. Cada um tem a sua regra para a etiqueta de volume e para a etiqueta de produto. Tudo roda no seu navegador,
          sem cadastro.
        </p>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <div className="grid gap-5 md:grid-cols-2">
          {MARKETPLACES.map((m) => (
            <div key={m.nome} className={`rounded-2xl border border-line bg-white/60 p-6 ${m.links.length ? "" : "opacity-70"}`}>
              <div className="mb-4 flex h-16 items-center justify-between gap-4">
                <LogoMarketplace nome={m.nome} altura={56} />
                {!m.links.length && <span className="rounded-full border border-line px-3 py-1 text-xs text-ink/60">Em breve</span>}
              </div>
              {m.links.length > 0 && (
                <ul className="space-y-2">
                  {m.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="block rounded-xl border border-line bg-paper px-4 py-3 transition-colors hover:border-ink hover:bg-white">
                        <span className="block font-medium">{l.t}</span>
                        <span className="block text-sm text-ink/60">{l.d}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      <footer className="mx-auto max-w-6xl px-6 py-10 text-sm text-ink/50">
        © {new Date().getFullYear()} Diego Rezende Digital · Conteúdo gratuito para e-commerce.
        <RodapeLegal />
      </footer>
    </main>
  );
}
