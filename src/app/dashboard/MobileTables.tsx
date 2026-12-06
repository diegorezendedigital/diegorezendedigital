"use client";
import { useEffect } from "react";

// No celular, marca cada tabela como "stack" e copia o texto do cabeçalho para cada célula (data-label).
function rotular(t: HTMLTableElement) {
  if (t.dataset.noStack !== undefined) return;
  const cab = t.querySelector("thead tr:last-child");
  if (!cab) return;
  const nomes: string[] = [];
  Array.from(cab.children).forEach((th) => {
    const n = Number((th as HTMLTableCellElement).colSpan) || 1;
    const txt = (th.textContent || "").replace(/[↑↓▲▼]/g, "").trim();
    for (let i = 0; i < n; i++) nomes.push(txt);
  });
  t.classList.add("stack");
  t.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => {
    let col = 0;
    Array.from(tr.children).forEach((td) => {
      const c = td as HTMLTableCellElement;
      const n = c.colSpan || 1;
      const nome = n === 1 ? nomes[col] : "";
      if (nome) {
        if (c.getAttribute("data-label") !== nome) c.setAttribute("data-label", nome);
      } else if (c.hasAttribute("data-label")) c.removeAttribute("data-label");
      col += n;
    });
  });
}

export default function MobileTables() {
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    let raf = 0;
    const rodar = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!mq.matches) return;
        document.querySelectorAll("table").forEach((t) => rotular(t as HTMLTableElement));
      });
    };
    const mo = new MutationObserver(rodar);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    mq.addEventListener("change", rodar);
    rodar();
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", rodar);
      cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
