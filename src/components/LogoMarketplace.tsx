// Logos dos marketplaces (arquivos em public/logos).

const ARQUIVOS: Record<string, string> = {
  "Mercado Livre": "mercado-livre",
  Shopee: "shopee",
  Amazon: "amazon",
  Magalu: "magalu",
};

export default function LogoMarketplace({ nome, altura = 48 }: { nome: string; altura?: number }) {
  const arq = ARQUIVOS[nome];
  if (!arq) return <span className="font-display text-xl font-semibold">{nome}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/logos/${arq}.png`} alt={nome} style={{ height: altura, width: "auto", maxWidth: "100%" }} />;
}
