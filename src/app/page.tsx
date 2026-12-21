import Link from "next/link";
import RodapeLegal from "@/components/RodapeLegal";
import LogoMarketplace from "@/components/LogoMarketplace";
import MarcaCodigo from "@/components/MarcaCodigo";

const FERRAMENTAS = [
  {
    titulo: "Calculadora de lucro",
    texto: "Simule uma venda e veja quanto cada marketplace desconta antes de definir o preço.",
    href: "/calculadora-gratis",
    cta: "Abrir a calculadora",
    marcas: [] as { nome: string; href: string }[],
    icone: <path d="M5 19V9M12 19V5M19 19v-7" />,
    tom: "bg-goldlight text-[#1B7F5C]",
  },
  {
    titulo: "Etiqueta de produto do Full",
    texto: "Leia o PDF do envio e gere a etiqueta com o código de barras, em A4 ou rolo.",
    href: "",
    cta: "",
    marcas: [
      { nome: "Mercado Livre", href: "/etiqueta-produto-mercado-livre-full" },
      { nome: "Shopee", href: "/etiqueta-produto-shopee-full" },
    ],
    icone: <path d="M5 5v14M9 5v14M13 5v14M17 5v14M20 5v14" />,
    tom: "bg-sky text-[#1F6E94]",
  },
  {
    titulo: "Etiqueta de volume do Full",
    texto: "Transforme o ZPL em PDF 100x150 ou A4. Direto no navegador, sem enviar o arquivo.",
    href: "",
    cta: "",
    marcas: [
      { nome: "Mercado Livre", href: "/etiqueta-zpl-mercado-livre-para-pdf-volume" },
      { nome: "Shopee", href: "/etiqueta-zpl-shopee-para-pdf-volume" },
    ],
    icone: <path d="M4 8h13l-3-3M20 16H7l3 3" />,
    tom: "bg-sky text-[#1F6E94]",
  },
];

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-paper font-body text-ink antialiased">
      {/* Topo com céu e onda */}
      <div className="relative overflow-hidden bg-gradient-to-b from-sky via-sky-soft to-paper">
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 140"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 h-24 w-full sm:h-[120px]"
        >
          <path d="M0 70 C 240 20, 480 120, 720 70 S 1200 20, 1440 70 L1440 140 L0 140 Z" fill="#F7FBFC" />
          <path d="M0 62 C 240 12, 480 112, 720 62 S 1200 12, 1440 62" fill="none" stroke="#7CCFB0" strokeWidth="2" />
          <path d="M0 46 C 240 -4, 480 96, 720 46 S 1200 -4, 1440 46" fill="none" stroke="#9BCBE0" strokeWidth="1.5" />
        </svg>

        <header className="relative">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5">
            <Link href="/" className="flex items-center gap-3 font-display text-xl font-bold tracking-tight">
              <MarcaCodigo />
              Diego Rezende Digital
            </Link>
            <nav className="flex items-center gap-5 text-[15px] sm:gap-7">
              <Link href="#ferramentas" className="hover:underline underline-offset-4">
                Ferramentas
              </Link>
              <Link href="#quem-sou" className="hidden hover:underline underline-offset-4 sm:inline">
                Quem sou
              </Link>
              <Link href="#videos" className="hidden hover:underline underline-offset-4 sm:inline">
                Vídeos
              </Link>
              <Link
                href="/login"
                className="rounded-[10px] bg-ink px-5 py-2.5 font-semibold text-white transition-colors hover:bg-inkdeep"
              >
                Entrar
              </Link>
            </nav>
          </div>
        </header>

        {/* Hero */}
        <section className="relative mx-auto max-w-6xl px-6 pb-36 pt-12 sm:pt-16">
          <div className="grid items-center gap-12 md:grid-cols-2 md:gap-16">
            <div>
              <h1 className="font-display text-5xl font-bold leading-[1.03] tracking-tight md:text-6xl">
                Cada venda tem um preço. Poucas têm margem real.
              </h1>
              <p className="mt-6 max-w-md text-xl leading-relaxed text-slate-600">
                Sou o Diego. Compartilho de graça, no YouTube e aqui, como vender online olhando para o número que
                importa: quanto sobra de verdade em cada venda.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link
                  href="/calculadora-gratis"
                  className="rounded-[10px] bg-ink px-6 py-3.5 font-semibold text-white transition-colors hover:bg-inkdeep"
                >
                  Usar a calculadora grátis
                </Link>
                <Link
                  href="#videos"
                  className="rounded-[10px] border-[1.5px] border-ink px-6 py-3 font-semibold transition-colors hover:bg-white/60"
                >
                  Assistir ao vídeo
                </Link>
              </div>
            </div>

            <div className="overflow-hidden rounded-[14px] border border-slate-300 bg-white shadow-[0_18px_40px_rgba(10,51,66,0.14)]">
              <div className="border-b border-line bg-slate-100 px-6 py-3 text-sm text-slate-600">
                Exemplo: Tênis Runner Pro no Mercado Livre
              </div>
              <div className="space-y-0 px-6 py-2 font-mono text-[15px]">
                {[
                  ["Preço de venda", "R$ 199,90"],
                  ["Custo do produto", "− R$ 89,00"],
                  ["Comissão (14%)", "− R$ 27,99"],
                  ["Taxa fixa (acima de R$ 79)", "− R$ 0,00"],
                ].map(([k, v], i) => (
                  <div key={k} className={"flex items-baseline justify-between gap-4 py-3 " + (i < 3 ? "border-b border-slate-100" : "")}>
                    <span className="font-body text-slate-600">{k}</span>
                    <span>{v}</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 bg-ink px-6 py-5">
                <div>
                  <p className="text-sm text-[#A9CFDD]">Lucro real</p>
                  <p className="font-mono text-3xl font-medium text-gold">R$ 82,91</p>
                </div>
                <p className="rounded-lg bg-gold/15 px-3 py-1.5 font-mono text-base font-medium text-gold">margem 41,5%</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Ferramentas */}
      <section id="ferramentas" className="mx-auto max-w-6xl px-6 pb-8 pt-4">
        <h2 className="font-display text-3xl font-bold tracking-tight md:text-4xl">Ferramentas gratuitas</h2>
        <p className="mt-2 max-w-2xl text-lg text-slate-600">Direto no navegador, sem cadastro.</p>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {FERRAMENTAS.map((f) => (
            <div key={f.titulo} className="flex flex-col rounded-[14px] border border-line bg-white p-6">
              <div className={"flex h-11 w-11 items-center justify-center rounded-xl " + f.tom} aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {f.icone}
                </svg>
              </div>
              <h3 className="mt-5 font-display text-2xl font-bold tracking-tight">{f.titulo}</h3>
              <p className="mt-2 flex-1 text-slate-600">{f.texto}</p>
              {f.href ? (
                <Link
                  href={f.href}
                  className="mt-6 inline-flex w-fit rounded-[10px] bg-ink px-5 py-2.5 font-semibold text-white transition-colors hover:bg-inkdeep"
                >
                  {f.cta}
                </Link>
              ) : (
                <div className="mt-6">
                  <div className="flex flex-wrap gap-2">
                    {f.marcas.map((m) => (
                      <Link
                        key={m.nome}
                        href={m.href}
                        aria-label={m.nome}
                        className="flex h-12 items-center rounded-xl border border-slate-300 bg-white px-4 transition-colors hover:border-ink"
                      >
                        <LogoMarketplace nome={m.nome} altura={24} />
                      </Link>
                    ))}
                    {["Amazon", "Magalu"].map((n) => (
                      <span
                        key={n}
                        title={n + ": em breve"}
                        className="flex h-12 items-center rounded-xl border border-dashed border-slate-300 px-4 opacity-45 grayscale"
                      >
                        <LogoMarketplace nome={n} altura={22} />
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 text-sm text-slate-500">Amazon e Magalu: em breve.</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="mt-5 text-sm text-slate-500">
          <Link href="/conversor-zpl" className="underline underline-offset-4">
            Ver todos os marketplaces
          </Link>
        </p>
      </section>

      {/* Quem sou */}
      <section id="quem-sou" className="mt-16 border-t border-line bg-white/60">
        <div className="mx-auto grid max-w-6xl gap-12 px-6 py-20 md:grid-cols-5">
          <div className="md:col-span-2">
            <h2 className="font-display text-3xl font-bold leading-tight tracking-tight md:text-4xl">
              Marketplace é o meu trabalho.
            </h2>
          </div>
          <div className="space-y-5 text-lg leading-relaxed text-slate-700 md:col-span-3">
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
                <span key={t} className="rounded-lg border border-line bg-paper px-3.5 py-1.5 text-[15px] text-slate-700">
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
          <h2 className="mb-3 font-display text-3xl font-bold tracking-tight md:text-4xl">Videoaulas gratuitas</h2>
          <p className="mb-10 max-w-2xl text-lg text-slate-600">
            Conteúdo gratuito e direto sobre vender melhor no e-commerce e nos marketplaces.
          </p>
          <div className="overflow-hidden rounded-[14px] bg-inkdeep shadow-[0_18px_40px_rgba(10,51,66,0.18)] lg:max-w-4xl">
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
        </div>
      </section>

      {/* CTA final */}
      <section className="mx-auto max-w-6xl px-6 pb-20">
        <div className="flex flex-wrap items-center justify-between gap-8 rounded-2xl bg-ink px-8 py-12 text-white sm:px-12">
          <div className="max-w-xl">
            <h2 className="font-display text-3xl font-bold tracking-tight md:text-4xl">Pare de vender no escuro.</h2>
            <p className="mt-3 text-lg text-[#B9DAE6]">
              Comece pela calculadora grátis e acompanhe as aulas gratuitas no canal.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/calculadora-gratis"
              className="rounded-[10px] bg-gold px-6 py-3.5 font-semibold text-ink transition-colors hover:bg-goldlight"
            >
              Usar a calculadora grátis
            </Link>
            <Link
              href="#videos"
              className="rounded-[10px] border-[1.5px] border-[#8FC3D6] px-6 py-3 font-semibold transition-colors hover:bg-white/10"
            >
              Assistir às aulas
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-slate-500">
          © {new Date().getFullYear()} Diego Rezende Digital · Conteúdo gratuito para e-commerce.
          <RodapeLegal />
        </div>
      </footer>
    </main>
  );
}
