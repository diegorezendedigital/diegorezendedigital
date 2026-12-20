import Link from "next/link";
import RodapeLegal from "@/components/RodapeLegal";

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-paper font-body text-ink antialiased">
      {/* Header */}
      <header className="border-b border-line">
        <div className="mx-auto max-w-6xl px-6 py-5 flex items-center justify-between">
          <span className="font-display text-xl font-semibold tracking-tight">
            Diego Rezende <span className="text-gold">Digital</span>
          </span>
          <nav className="flex items-center gap-6 text-sm">
            <Link href="#quem-sou" className="hidden sm:inline hover:text-gold transition-colors">
              Quem sou
            </Link>
            <Link href="#videos" className="hidden sm:inline hover:text-gold transition-colors">
              Vídeos
            </Link>
            <Link href="/calculadora-gratis" className="hover:text-gold transition-colors">
              Calculadora grátis
            </Link>
            <Link href="/conversor-zpl" className="hover:text-gold transition-colors">
              Conversor ZPL
            </Link>
            <Link
              href="/login"
              className="rounded-full border border-ink px-4 py-2 hover:bg-ink hover:text-paper transition-colors"
            >
              Entrar
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-6 pt-20 pb-24">
        <div className="grid md:grid-cols-2 gap-16 items-center">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-clay mb-6">
              Conteúdo gratuito para e-commerce · Aulas · Ferramentas
            </p>
            <h1 className="font-display text-5xl md:text-6xl font-semibold leading-[1.05] tracking-tight">
              Cada venda tem um preço.
              <br />
              Poucas têm <span className="text-gold">margem real.</span>
            </h1>
            <p className="mt-6 text-lg text-ink/70 max-w-md leading-relaxed">
              Sou o Diego. Compartilho de graça, no YouTube e aqui, como vender online olhando
              para o número que importa: quanto sobra de verdade em cada venda.
            </p>
            <div className="mt-10 flex items-center gap-4">
              <Link
                href="#videos"
                className="rounded-full bg-ink text-paper px-7 py-3.5 font-medium hover:bg-inkdeep transition-colors"
              >
                Assistir ao vídeo
              </Link>
              <Link
                href="/calculadora-gratis"
                className="text-ink/70 hover:text-ink underline underline-offset-4 decoration-line"
              >
                Usar a calculadora grátis
              </Link>
            </div>
          </div>

          <div className="bg-inkdeep text-paper rounded-2xl p-8 font-mono text-sm shadow-xl">
            <p className="text-goldlight text-xs uppercase tracking-widest mb-6">Exemplo — Tênis Runner Pro</p>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-paper/60">Preço de venda</span>
                <span>R$ 199,90</span>
              </div>
              <div className="flex justify-between">
                <span className="text-paper/60">Custo do produto</span>
                <span>− R$ 89,00</span>
              </div>
              <div className="flex justify-between">
                <span className="text-paper/60">Comissão Mercado Livre (14%)</span>
                <span>− R$ 27,99</span>
              </div>
              <div className="flex justify-between">
                <span className="text-paper/60">Taxa fixa (acima de R$ 79)</span>
                <span>− R$ 0,00</span>
              </div>
            </div>
            <div className="receipt-tick my-6" />
            <div className="flex justify-between items-baseline">
              <span className="text-goldlight uppercase text-xs tracking-widest">Lucro real</span>
              <span className="text-2xl text-goldlight font-semibold">R$ 82,91</span>
            </div>
            <p className="text-paper/40 text-xs mt-2">41,5% de margem líquida</p>
          </div>
        </div>
      </section>

      {/* Quem sou */}
      <section id="quem-sou" className="border-t border-line bg-white/40">
        <div className="mx-auto max-w-6xl px-6 py-20 grid md:grid-cols-5 gap-12">
          <div className="md:col-span-2">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-clay mb-4">Quem sou</p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold leading-tight">
              Marketplace é o meu trabalho.
            </h2>
          </div>
          <div className="md:col-span-3 space-y-5 text-ink/75 text-lg leading-relaxed">
            <p>
              Aprendi na prática a vender em marketplace: criei processos e coloquei para vender online negócios que
              nunca tinham vendido. Passei por sistemas, ERPs e integradores do dia a dia do vendedor, como Bling, Olist
              e Upseller.
            </p>
            <p>
              O Diego Rezende Digital nasceu para transformar essa experiência em conteúdo gratuito para quem vende
              online: aulas, ferramentas e materiais para você aplicar na sua loja.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {["Mercado Livre", "Shopee", "TikTok Shop", "Precificação", "Processos", "ERP e integradores"].map((t) => (
                <span key={t} className="rounded-full border border-line bg-paper px-4 py-1.5 text-sm text-ink/80">
                  {t}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Vídeos */}
      <section id="videos" className="border-t border-line">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-clay mb-4">Canal no YouTube</p>
          <h2 className="font-display text-3xl md:text-4xl font-semibold mb-3">Videoaulas gratuitas</h2>
          <p className="text-ink/60 mb-10 max-w-2xl">Conteúdo gratuito e direto sobre vender melhor no e-commerce e nos marketplaces.</p>
          <div className="grid lg:grid-cols-3 gap-8 items-start">
            <div className="lg:col-span-2 overflow-hidden rounded-2xl bg-inkdeep shadow-xl">
              <div className="aspect-video">
                <iframe
                  className="h-full w-full"
                  src="https://www.youtube-nocookie.com/embed/pkPr5KZJ5UA"
                  title="Vídeo do canal Diego Rezende Digital"
                  loading="lazy"
                  allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
            </div>
            <div className="space-y-5">
              <div className="rounded-2xl border border-line bg-white/60 p-6">
                <p className="font-mono text-xs uppercase tracking-widest text-clay mb-2">Material gratuito</p>
                <h3 className="font-display text-xl font-medium mb-2">Calculadora de lucro</h3>
                <p className="text-ink/70 leading-relaxed mb-4">
                  Para acompanhar as aulas: simule uma venda e veja quanto cada marketplace desconta antes de definir o
                  preço.
                </p>
                <Link
                  href="/calculadora-gratis"
                  className="inline-block rounded-full bg-ink text-paper px-6 py-3 font-medium hover:bg-inkdeep transition-colors"
                >
                  Abrir a calculadora
                </Link>
              </div>
              <div className="rounded-2xl border border-line bg-white/60 p-6">
                <p className="font-mono text-xs uppercase tracking-widest text-clay mb-2">Ferramenta gratuita</p>
                <h3 className="font-display text-xl font-medium">Etiquetas Full</h3>
                <p className="mb-3 text-ink/60">Escolha o marketplace</p>
                <p className="text-ink/70 leading-relaxed mb-4">
                  Etiquetas de volume e de produto para o envio ao Full. Direto no navegador, sem enviar o arquivo.
                </p>
                <p className="mb-2 font-medium">Mercado Livre</p>
                <ul className="mb-4 space-y-2">
                  {[
                    { t: "Etiqueta de volume: ZPL para PDF 100x150 ou A4", href: "/etiqueta-zpl-mercado-livre-para-pdf-volume" },
                    { t: "Etiqueta de produto: ler o PDF do envio e gerar o código de barras", href: "/etiqueta-produto-mercado-livre-full" },
                  ].map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-3 font-medium hover:border-ink hover:bg-white transition-colors"
                      >
                        <span>{l.t}</span>
                        <svg viewBox="0 0 8 12" className="h-3 w-2 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M1.5 1.5L6 6l-4.5 4.5" />
                        </svg>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-ink/50">
                  Amazon, Shopee e Magalu: em breve.{" "}
                  <Link href="/conversor-zpl" className="underline">
                    Ver todos os marketplaces
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA final */}
      <section className="border-t border-line bg-inkdeep text-paper">
        <div className="mx-auto max-w-6xl px-6 py-20 text-center">
          <h2 className="font-display text-3xl md:text-4xl font-semibold mb-3">Pare de vender no escuro.</h2>
          <p className="text-paper/70 mb-8 max-w-xl mx-auto">
            Comece pela calculadora grátis e acompanhe as aulas gratuitas no canal.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/calculadora-gratis"
              className="inline-block rounded-full bg-gold text-inkdeep px-8 py-4 font-medium hover:bg-goldlight transition-colors"
            >
              Usar a calculadora grátis
            </Link>
            <Link
              href="#videos"
              className="inline-block rounded-full border border-paper/40 px-8 py-4 font-medium hover:bg-paper hover:text-inkdeep transition-colors"
            >
              Assistir às aulas
            </Link>
          </div>
        </div>
      </section>

      <footer className="mx-auto max-w-6xl px-6 py-10 text-sm text-ink/50">
        © {new Date().getFullYear()} Diego Rezende Digital · Conteúdo gratuito para e-commerce.
        <RodapeLegal />
      </footer>
    </main>
  );
}
