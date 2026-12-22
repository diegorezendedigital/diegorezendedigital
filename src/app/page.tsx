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

const FAQ = [
  {
    p: "As ferramentas são grátis?",
    r: "Sim. A calculadora e as etiquetas do Full são gratuitas e funcionam direto no navegador.",
  },
  {
    p: "Preciso criar conta para usar?",
    r: "Não. Você abre a ferramenta e usa. O painel com login é opcional.",
  },
  {
    p: "Meu arquivo ZPL ou PDF é enviado para algum servidor?",
    r: "Não. A conversão acontece no seu navegador, então o arquivo não sai do seu computador.",
  },
  {
    p: "Posso imprimir em rolo e em folha A4?",
    r: "Pode. A etiqueta de volume sai em PDF 100x150 para rolo ou em A4, e a etiqueta de produto também tem as duas opções.",
  },
  {
    p: "Funciona para Amazon e Magalu?",
    r: "Ainda não. Mercado Livre e Shopee já estão prontos, e Amazon e Magalu estão em preparação.",
  },
];

// Indicação da UpSeller (link de afiliado). O benefício e as condições estão na central de ajuda da UpSeller.
const LINK_UPSELLER = "https://app.upseller.com/register?aff=6WP5PW4P";

// Série de vídeos sobre o UpSeller. Quando o vídeo estiver no YouTube, é só preencher o "youtube" (id do vídeo).
const SERIE_UPSELLER: { titulo: string; texto: string; youtube?: string }[] = [
  { titulo: "Primeiros passos e cadastro", texto: "Criar a conta, conectar a primeira loja e entender o painel." },
  { titulo: "Conectar Mercado Livre, Shopee e TikTok Shop", texto: "Integrar os marketplaces e importar seus anúncios." },
  { titulo: "Produtos, estoque e kits", texto: "Cadastrar produtos e manter o estoque certo em todas as lojas." },
  { titulo: "Pedidos, etiquetas e nota fiscal", texto: "Do pedido à expedição, com a nota fiscal emitida." },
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
          <defs>
            <linearGradient id="onda-g1" gradientUnits="userSpaceOnUse" x1="-1440" y1="0" x2="2880" y2="0">
              <stop offset="0.000" stopColor="#0E9F7A" /><stop offset="0.167" stopColor="#1FB8C9" /><stop offset="0.333" stopColor="#0E9F7A" /><stop offset="0.500" stopColor="#1FB8C9" /><stop offset="0.667" stopColor="#0E9F7A" /><stop offset="0.833" stopColor="#1FB8C9" /><stop offset="1.000" stopColor="#0E9F7A" />
            </linearGradient>
            <linearGradient id="onda-g2" gradientUnits="userSpaceOnUse" x1="-1440" y1="0" x2="2880" y2="0">
              <stop offset="0.000" stopColor="#1F6E94" /><stop offset="0.167" stopColor="#3FA7D6" /><stop offset="0.333" stopColor="#1F6E94" /><stop offset="0.500" stopColor="#3FA7D6" /><stop offset="0.667" stopColor="#1F6E94" /><stop offset="0.833" stopColor="#3FA7D6" /><stop offset="1.000" stopColor="#1F6E94" />
            </linearGradient>
            <filter id="onda-brilho" filterUnits="userSpaceOnUse" x="-1440" y="-60" width="4320" height="260">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>
          <g className="onda-a">
            <path d="M-1440 70 C -1200 20, -960 120, -720 70 S -240 20, 0 70 C 240 20, 480 120, 720 70 S 1200 20, 1440 70 C 1680 20, 1920 120, 2160 70 S 2640 20, 2880 70 L2880 140 L-1440 140 Z" fill="#F7FBFC" />
            <path d="M-1440 62 C -1200 12, -960 112, -720 62 S -240 12, 0 62 C 240 12, 480 112, 720 62 S 1200 12, 1440 62 C 1680 12, 1920 112, 2160 62 S 2640 12, 2880 62" fill="none" stroke="url(#onda-g1)" strokeWidth="9" opacity="0.45" filter="url(#onda-brilho)" />
            <path d="M-1440 62 C -1200 12, -960 112, -720 62 S -240 12, 0 62 C 240 12, 480 112, 720 62 S 1200 12, 1440 62 C 1680 12, 1920 112, 2160 62 S 2640 12, 2880 62" fill="none" stroke="url(#onda-g1)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M-1440 60 C -1200 10, -960 110, -720 60 S -240 10, 0 60 C 240 10, 480 110, 720 60 S 1200 10, 1440 60 C 1680 10, 1920 110, 2160 60 S 2640 10, 2880 60" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.75" />
            <path className="brilho-a" style={{ animationDelay: "0.00s" }} d="M-1224 43 L-1222.3 47.3 L-1218 49 L-1222.3 50.7 L-1224 55 L-1225.7 50.7 L-1230 49 L-1225.7 47.3 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "0.37s" }} d="M-900 67 L-897.5 73.5 L-891 76 L-897.5 78.5 L-900 85 L-902.5 78.5 L-909 76 L-902.5 73.5 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "0.74s" }} d="M-468 22 L-466.3 26.3 L-462 28 L-466.3 29.7 L-468 34 L-469.7 29.7 L-474 28 L-469.7 26.3 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "1.11s" }} d="M-144 29 L-141.5 35.5 L-135 38 L-141.5 40.5 L-144 47 L-146.5 40.5 L-153 38 L-146.5 35.5 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "1.48s" }} d="M216 43 L217.7 47.3 L222 49 L217.7 50.7 L216 55 L214.3 50.7 L210 49 L214.3 47.3 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "1.85s" }} d="M540 67 L542.5 73.5 L549 76 L542.5 78.5 L540 85 L537.5 78.5 L531 76 L537.5 73.5 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "2.22s" }} d="M972 22 L973.7 26.3 L978 28 L973.7 29.7 L972 34 L970.3 29.7 L966 28 L970.3 26.3 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "2.59s" }} d="M1296 29 L1298.5 35.5 L1305 38 L1298.5 40.5 L1296 47 L1293.5 40.5 L1287 38 L1293.5 35.5 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "2.96s" }} d="M1656 43 L1657.7 47.3 L1662 49 L1657.7 50.7 L1656 55 L1654.3 50.7 L1650 49 L1654.3 47.3 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "0.33s" }} d="M1980 67 L1982.5 73.5 L1989 76 L1982.5 78.5 L1980 85 L1977.5 78.5 L1971 76 L1977.5 73.5 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "0.70s" }} d="M2412 22 L2413.7 26.3 L2418 28 L2413.7 29.7 L2412 34 L2410.3 29.7 L2406 28 L2410.3 26.3 Z" fill="#FFFFFF" /><path className="brilho-a" style={{ animationDelay: "1.07s" }} d="M2736 29 L2738.5 35.5 L2745 38 L2738.5 40.5 L2736 47 L2733.5 40.5 L2727 38 L2733.5 35.5 Z" fill="#FFFFFF" />
          </g>
          <g className="onda-b">
            <path d="M-1440 44 C -1200 -6, -960 94, -720 44 S -240 -6, 0 44 C 240 -6, 480 94, 720 44 S 1200 -6, 1440 44 C 1680 -6, 1920 94, 2160 44 S 2640 -6, 2880 44" fill="none" stroke="url(#onda-g2)" strokeWidth="8" opacity="0.4" filter="url(#onda-brilho)" />
            <path d="M-1440 44 C -1200 -6, -960 94, -720 44 S -240 -6, 0 44 C 240 -6, 480 94, 720 44 S 1200 -6, 1440 44 C 1680 -6, 1920 94, 2160 44 S 2640 -6, 2880 44" fill="none" stroke="url(#onda-g2)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M-1440 42 C -1200 -8, -960 92, -720 42 S -240 -8, 0 42 C 240 -8, 480 92, 720 42 S 1200 -8, 1440 42 C 1680 -8, 1920 92, 2160 42 S 2640 -8, 2880 42" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.65" />
            <path className="brilho-a" style={{ animationDelay: "1.11s" }} d="M-1044 43 L-1042.6 46.6 L-1039 48 L-1042.6 49.4 L-1044 53 L-1045.4 49.4 L-1049 48 L-1045.4 46.6 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "1.48s" }} d="M-612 18 L-610.0 23.0 L-605 25 L-610.0 27.0 L-612 32 L-614.0 27.0 L-619 25 L-614.0 23.0 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "1.85s" }} d="M-288 3 L-286.6 6.6 L-283 8 L-286.6 9.4 L-288 13 L-289.4 9.4 L-293 8 L-289.4 6.6 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "2.22s" }} d="M396 41 L398.0 46.0 L403 48 L398.0 50.0 L396 55 L394.0 50.0 L389 48 L394.0 46.0 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "2.59s" }} d="M828 20 L829.4 23.6 L833 25 L829.4 26.4 L828 30 L826.6 26.4 L823 25 L826.6 23.6 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "2.96s" }} d="M1152 1 L1154.0 6.0 L1159 8 L1154.0 10.0 L1152 15 L1150.0 10.0 L1145 8 L1150.0 6.0 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "0.33s" }} d="M1836 43 L1837.4 46.6 L1841 48 L1837.4 49.4 L1836 53 L1834.6 49.4 L1831 48 L1834.6 46.6 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "0.70s" }} d="M2268 18 L2270.0 23.0 L2275 25 L2270.0 27.0 L2268 32 L2266.0 27.0 L2261 25 L2266.0 23.0 Z" fill="#E8FBFF" /><path className="brilho-a" style={{ animationDelay: "1.07s" }} d="M2592 3 L2593.4 6.6 L2597 8 L2593.4 9.4 L2592 13 L2590.6 9.4 L2587 8 L2590.6 6.6 Z" fill="#E8FBFF" />
          </g>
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

      {/* Destaque: calculadora */}
      <section className="mx-auto max-w-6xl px-6 py-16 md:py-24">
        <div className="grid items-center gap-12 md:grid-cols-2 md:gap-16">
          <div>
            <p className="text-sm font-medium text-[#1F6E94]">Calculadora de lucro</p>
            <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight md:text-4xl">
              Saiba o lucro exato de cada venda.
            </h2>
            <p className="mt-4 text-xl font-semibold">Não o que você acha. O que realmente sobrou.</p>
            <p className="mt-4 max-w-lg text-lg leading-relaxed text-slate-600">
              Informe o custo e o preço e veja a comissão, a taxa fixa e o frete de cada marketplace. Antes de
              anunciar, você já sabe se a venda paga a conta.
            </p>
            <Link
              href="/calculadora-gratis"
              className="mt-8 inline-flex rounded-[10px] bg-ink px-6 py-3.5 font-semibold text-white transition-colors hover:bg-inkdeep"
            >
              Abrir a calculadora
            </Link>
          </div>
          <div className="relative rounded-[14px] bg-gradient-to-b from-ink to-inkdeep p-6 pb-40 sm:p-10 sm:pb-40" aria-hidden="true">
            <div className="w-60 rounded-xl border border-line bg-white p-4 shadow-[0_10px_26px_rgba(0,0,0,0.25)]">
              <p className="text-sm text-slate-500">Receita (exemplo)</p>
              <p className="mt-1 font-mono text-2xl font-medium">R$ 4.409,50</p>
              <p className="text-sm text-slate-500">12 vendas</p>
            </div>
            <div className="absolute bottom-24 right-4 w-60 rounded-xl border border-line bg-white p-4 shadow-[0_10px_26px_rgba(10,51,66,0.10)] sm:right-8">
              <p className="text-sm text-slate-500">Custos totais</p>
              <p className="mt-1 font-mono text-2xl font-medium text-clay">R$ 4.084,76</p>
              <p className="text-sm text-slate-500">Produto, taxas e frete</p>
            </div>
            <div className="absolute bottom-6 left-4 w-60 rounded-xl border border-line bg-white p-4 shadow-[0_10px_26px_rgba(10,51,66,0.10)] sm:left-10">
              <p className="text-sm text-slate-500">Lucro líquido</p>
              <p className="mt-1 font-mono text-2xl font-medium text-[#1B7F5C]">R$ 323,94</p>
              <span className="mt-1 inline-block rounded-md bg-goldlight px-2 py-0.5 font-mono text-sm text-[#1B7F5C]">
                margem 7,3%
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Destaque: etiquetas */}
      <section className="border-y border-line bg-white/60">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 md:grid-cols-2 md:gap-16 md:py-24">
          <div className="order-2 md:order-1">
            <div className="relative rounded-[14px] bg-gradient-to-b from-sky to-sky-soft p-6 sm:p-10" aria-hidden="true">
              <div className="mx-auto w-full max-w-[260px] rounded-lg border border-slate-300 bg-white p-4 shadow-[0_10px_26px_rgba(10,51,66,0.10)]">
                <p className="font-mono text-xs text-slate-500">Full · volume 1 de 3</p>
                <div className="mt-3 flex h-20 items-stretch justify-between gap-[3px]">
                  {[3, 1, 2, 1, 4, 1, 1, 3, 2, 1, 3, 1, 2, 4, 1, 2, 1, 3, 1, 2].map((w, i) => (
                    <span key={i} className="bg-ink" style={{ width: w * 2 }} />
                  ))}
                </div>
                <p className="mt-2 text-center font-mono text-xs tracking-wider text-slate-600">0000 0000 0000</p>
              </div>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {["ZPL para PDF", "100x150", "A4", "No navegador"].map((t) => (
                  <span key={t} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-slate-700">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="order-1 md:order-2">
            <p className="text-sm font-medium text-[#1F6E94]">Etiquetas do Full</p>
            <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight md:text-4xl">
              Etiqueta pronta sem retrabalho.
            </h2>
            <p className="mt-4 text-xl font-semibold">Do arquivo do marketplace direto para a impressora.</p>
            <p className="mt-4 max-w-lg text-lg leading-relaxed text-slate-600">
              Converta o ZPL em PDF e gere a etiqueta de produto com código de barras para o Mercado Livre e a
              Shopee. O arquivo é lido no seu navegador, sem envio para servidor.
            </p>
            <Link
              href="/conversor-zpl"
              className="mt-8 inline-flex rounded-[10px] bg-ink px-6 py-3.5 font-semibold text-white transition-colors hover:bg-inkdeep"
            >
              Ver as etiquetas
            </Link>
          </div>
        </div>
      </section>

      {/* Recomendação: UpSeller */}
      <section id="upseller" className="mx-auto max-w-6xl px-6 py-16 md:py-24">
        <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-ink to-inkdeep text-white">
          <div className="grid gap-10 p-8 sm:p-12 md:grid-cols-5 md:gap-14">
            <div className="md:col-span-3">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/upseller/logo.png" alt="Logo do UpSeller" width={32} height={32} className="h-8 w-auto" />
                </span>
                <div>
                  <p className="font-display text-xl font-bold leading-none">UpSeller</p>
                  <p className="mt-1 text-sm font-medium text-gold">ERP que eu recomendo</p>
                </div>
              </div>
              <h2 className="mt-6 font-display text-3xl font-bold leading-tight tracking-tight md:text-4xl">
                Organize pedidos, estoque e notas no UpSeller.
              </h2>
              <p className="mt-4 max-w-xl text-lg leading-relaxed text-[#B9DAE6]">
                Trabalho com marketplace há anos e já passei por vários ERPs. O UpSeller reúne Mercado Livre, Shopee, TikTok Shop e outros canais em um só painel, com produtos, estoque, pedidos e nota fiscal.
              </p>
              <ul className="mt-6 grid max-w-xl gap-2 text-[15px] text-[#DCEFF6] sm:grid-cols-2">
                {["Várias lojas em um só lugar", "Estoque sincronizado entre as lojas", "Pedidos e envios organizados", "Emissão de nota fiscal"].map((t) => (
                  <li key={t} className="flex items-start gap-2">
                    <span aria-hidden="true" className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-gold" />
                    {t}
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href={LINK_UPSELLER}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  className="rounded-[10px] bg-gold px-6 py-3.5 font-semibold text-ink transition-colors hover:bg-goldlight"
                >
                  Criar conta no UpSeller
                </a>
                <a href="#serie-upseller" className="font-semibold underline underline-offset-4">
                  Ver a série de vídeos
                </a>
              </div>
              <p className="mt-5 max-w-xl text-xs leading-relaxed text-[#8FC3D6]">
                Este é um link de indicação: se você assinar, o Diego Rezende Digital pode receber uma comissão da UpSeller.
              </p>
            </div>
            <div className="md:col-span-2">
              <div className="rounded-[14px] border border-white/15 bg-white/10 p-6">
                <p className="text-sm text-[#B9DAE6]">Quem entra pelo meu link</p>
                <p className="mt-2 font-display text-4xl font-bold text-gold">15 dias grátis</p>
                <p className="mt-2 text-[#DCEFF6]">do plano pago inicial, para testar com calma.</p>
                <p className="mt-4 text-xs leading-relaxed text-[#8FC3D6]">
                  Depois do cadastro pelo link, você resgata o benefício na sua conta do UpSeller. As regras de resgate e a validade são da UpSeller.
                </p>
              </div>
            </div>
          </div>
          <div className="grid gap-4 px-8 pb-8 sm:px-12 sm:pb-12 lg:grid-cols-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/upseller/banner-app.webp" alt="UpSeller: app de ERP para vender no Mercado Livre, Shopee, TikTok Shop, Shein, Magalu e outros canais, com o painel de vendas do dia no celular" width={1400} height={788} loading="lazy" className="h-full w-full rounded-[14px] object-cover" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/upseller/recursos.webp" alt="Recursos do UpSeller: emissão de NF-e, etiquetas em massa, edição massiva de anúncios, alerta de estoque baixo, relatórios e outros" width={1142} height={863} loading="lazy" className="h-full w-full rounded-[14px] bg-white object-contain" />
          </div>
        </div>
      </section>

      {/* Série de vídeos: UpSeller */}
      <section id="serie-upseller" className="border-t border-line bg-white/60">
        <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
          <h2 className="font-display text-3xl font-bold tracking-tight md:text-4xl">Série: UpSeller do zero</h2>
          <p className="mt-2 max-w-2xl text-lg text-slate-600">Passo a passo para configurar o ERP e organizar a operação.</p>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SERIE_UPSELLER.map((e, i) => (
              <div key={e.titulo} className="flex flex-col overflow-hidden rounded-[14px] border border-line bg-white">
                {e.youtube ? (
                  <div className="aspect-video bg-inkdeep">
                    <iframe
                      className="h-full w-full"
                      src={`https://www.youtube-nocookie.com/embed/${e.youtube}`}
                      title={e.titulo}
                      loading="lazy"
                      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                    />
                  </div>
                ) : (
                  <div className="flex aspect-video items-center justify-center bg-gradient-to-b from-sky to-sky-soft">
                    <span className="rounded-lg bg-white/80 px-3 py-1.5 text-sm font-medium text-slate-600">Em breve</span>
                  </div>
                )}
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-sm text-slate-500">Aula {i + 1}</p>
                  <h3 className="mt-1 font-display text-lg font-bold leading-snug">{e.titulo}</h3>
                  <p className="mt-2 text-sm text-slate-600">{e.texto}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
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

      {/* Perguntas frequentes */}
      <section id="duvidas" className="border-t border-line">
        <div className="mx-auto max-w-3xl px-6 py-20">
          <h2 className="text-center font-display text-3xl font-bold tracking-tight md:text-4xl">
            Tire suas dúvidas
          </h2>
          <div className="mt-10 divide-y divide-line border-y border-line">
            {FAQ.map((f) => (
              <details key={f.p} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                  {f.p}
                  <span aria-hidden="true" className="font-mono text-2xl text-[#1B7F5C] transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 max-w-2xl text-slate-600">{f.r}</p>
              </details>
            ))}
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
