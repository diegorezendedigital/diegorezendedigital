/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Roxos padrão do Tailwind trocados pela paleta mar e céu (calculadora, painel)
        indigo: { 50: "#EEF6F9", 100: "#DCEFF6", 200: "#B9DCE9", 300: "#8FC3D6", 400: "#4FA0BD", 500: "#1F6E94", 600: "#0F5A78", 700: "#0A3342", 800: "#082B38", 900: "#062431" },
        violet: { 50: "#E7F7F2", 100: "#D5F0E4", 200: "#A9E3CB", 300: "#7CD3B0", 400: "#4FC196", 500: "#25A87C", 600: "#1B8A66", 700: "#176B4E", 800: "#11523C", 900: "#0C3D2D" },
        fuchsia: { 50: "#E8F6F6", 100: "#CDEBEB", 200: "#9ED7D7", 300: "#6BC0C0", 400: "#3FA8A8", 500: "#1F8A8A", 600: "#1A7474", 700: "#155E5E", 800: "#104848", 900: "#0B3434" },
        // Cor de ação (azul-petróleo do mar profundo)
        brand: { DEFAULT: "#0A3342", dark: "#062431", light: "#DCEFF6" },
        // Identidade visual da página de apresentação e do login
        ink: "#0A3342",
        inkdeep: "#062431",
        paper: "#F7FBFC",
        // Verde-natureza: lucro e destaques
        gold: "#6FD3AA",
        goldlight: "#D5F0E4",
        clay: "#E8705F",
        sky: { DEFAULT: "#C9E7F4", soft: "#E3F3F9" },
        line: "#D6E8F0",
        // Neutros com leve tom de mar (substituem o cinza padrão do Tailwind em todo o painel)
        slate: {
          50: "#F7FBFC",
          100: "#EEF6F9",
          200: "#D6E8F0",
          300: "#B5D5E4",
          400: "#7FA3B3",
          500: "#4A7080",
          600: "#2F5666",
          700: "#1F4555",
          800: "#0F3A49",
          900: "#0A3342",
        },
      },
      fontFamily: {
        display: ["Familjen Grotesk", "system-ui", "sans-serif"],
        body: ["Familjen Grotesk", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      // Cantos nem quadrados nem redondos demais
      borderRadius: {
        lg: "8px",
        xl: "10px",
        "2xl": "12px",
        "3xl": "14px",
      },
      boxShadow: {
        card: "0 10px 30px rgba(10, 51, 66, 0.08)",
        soft: "0 2px 10px rgba(10, 51, 66, 0.10)",
      },
    },
  },
  plugins: [],
};
