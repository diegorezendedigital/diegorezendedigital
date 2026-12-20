// Zip sem compressão (método "store"): suficiente para juntar PDFs já prontos.

const TABELA: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  TABELA[n] = c >>> 0;
}

function crc32(d: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = TABELA[(c ^ d[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function criarZip(arquivos: { nome: string; dados: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let pos = 0;
  const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
  const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n >>> 0, true);
  for (const a of arquivos) {
    const nome = enc.encode(a.nome);
    const crc = crc32(a.dados);
    const loc = new Uint8Array(30 + nome.length);
    const v = new DataView(loc.buffer);
    u32(v, 0, 0x04034b50);
    u16(v, 4, 20);
    u16(v, 6, 0x0800); // nome em UTF-8
    u32(v, 14, crc);
    u32(v, 18, a.dados.length);
    u32(v, 22, a.dados.length);
    u16(v, 26, nome.length);
    loc.set(nome, 30);
    partes.push(loc, a.dados);
    const cen = new Uint8Array(46 + nome.length);
    const w = new DataView(cen.buffer);
    u32(w, 0, 0x02014b50);
    u16(w, 4, 20);
    u16(w, 6, 20);
    u16(w, 8, 0x0800);
    u32(w, 16, crc);
    u32(w, 20, a.dados.length);
    u32(w, 24, a.dados.length);
    u16(w, 28, nome.length);
    u32(w, 42, pos);
    cen.set(nome, 46);
    central.push(cen);
    pos += loc.length + a.dados.length;
  }
  const tamCentral = central.reduce((s, c) => s + c.length, 0);
  const fim = new Uint8Array(22);
  const f = new DataView(fim.buffer);
  u32(f, 0, 0x06054b50);
  u16(f, 8, arquivos.length);
  u16(f, 10, arquivos.length);
  u32(f, 12, tamCentral);
  u32(f, 16, pos);
  const todas = [...partes, ...central, fim];
  const out = new Uint8Array(todas.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of todas) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
