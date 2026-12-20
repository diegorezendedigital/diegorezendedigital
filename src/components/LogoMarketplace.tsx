// Marcas simplificadas dos marketplaces (cor da marca + inicial), desenhadas aqui mesmo.

const MARCAS: Record<string, { fundo: string; texto: string; letra: string }> = {
  "Mercado Livre": { fundo: "#FFE600", texto: "#2D3277", letra: "ML" },
  Shopee: { fundo: "#EE4D2D", texto: "#FFFFFF", letra: "S" },
  Amazon: { fundo: "#232F3E", texto: "#FF9900", letra: "a" },
  Magalu: { fundo: "#0086FF", texto: "#FFFFFF", letra: "M" },
};

export default function LogoMarketplace({ nome, tamanho = 56 }: { nome: string; tamanho?: number }) {
  const m = MARCAS[nome] ?? { fundo: "#ddd", texto: "#333", letra: nome.slice(0, 1) };
  return (
    <svg viewBox="0 0 56 56" width={tamanho} height={tamanho} role="img" aria-label={nome} className="shrink-0">
      <rect width="56" height="56" rx="14" fill={m.fundo} />
      <text x="28" y="37" textAnchor="middle" fontFamily="Arial,Helvetica,sans-serif" fontWeight="700" fontSize={m.letra.length > 1 ? 24 : 32} fill={m.texto}>
        {m.letra}
      </text>
      {nome === "Amazon" && <path d="M14 44q14 7 28 0" fill="none" stroke="#FF9900" strokeWidth="3" strokeLinecap="round" />}
    </svg>
  );
}
