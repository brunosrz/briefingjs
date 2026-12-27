// Decoder PNG próprio, sem dependência: o diff de screenshot
// precisa dos pixels RGBA do render (Playwright/CDP entregam PNG;
// render externo opcional também é PNG). Suporta o que navegador
// gera — bit depth 8, color types 0 (cinza), 2 (RGB), 3 (paleta),
// 4 (cinza+alfa), 6 (RGBA), sem entrelaçamento. Fora disso, erro
// legível vira limitação declared no gate, nunca pixel inventado.

import { inflateSync } from "node:zlib";

export interface DecodedPng {
  width: number;
  height: number;
  /** RGBA, width*height*4 bytes, ordem das linhas. */
  pixels: Uint8Array;
}

const CANAIS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function decodePng(bytes: Uint8Array): DecodedPng {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 8 || signature.some((b, i) => bytes[i] !== b))
    throw new Error("não é PNG (signature ausente)");
  const u32 = (i: number) =>
    ((bytes[i] ?? 0) << 24) |
    ((bytes[i + 1] ?? 0) << 16) |
    ((bytes[i + 2] ?? 0) << 8) |
    (bytes[i + 3] ?? 0);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 0;
  let paleta: Uint8Array | null = null;
  let transparencia: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const size = u32(pos);
    const kind = String.fromCharCode(
      bytes[pos + 4] ?? 0,
      bytes[pos + 5] ?? 0,
      bytes[pos + 6] ?? 0,
      bytes[pos + 7] ?? 0,
    );
    const data = bytes.subarray(pos + 8, pos + 8 + size);
    if (kind === "IHDR") {
      width = u32(pos + 8);
      height = u32(pos + 12);
      bitDepth = data[8] ?? 0;
      colorType = data[9] ?? -1;
      interlace = data[12] ?? 0;
    } else if (kind === "PLTE") paleta = data;
    else if (kind === "tRNS") transparencia = data;
    else if (kind === "IDAT") idat.push(data);
    else if (kind === "IEND") break;
    pos += 12 + size;
  }
  if (!width || !height) throw new Error("PNG sem IHDR válido");
  if (bitDepth !== 8)
    throw new Error(`PNG com bit depth ${bitDepth} não suportado (só 8)`);
  const canais = CANAIS[colorType];
  if (!canais) throw new Error(`PNG com color type ${colorType} não suportado`);
  if (interlace !== 0)
    throw new Error(
      "PNG entrelaçado (Adam7) não suportado pelo decoder próprio",
    );
  if (colorType === 3 && !paleta) throw new Error("PNG de paleta sem PLTE");
  if (idat.length === 0) throw new Error("PNG sem IDAT");

  const bruto = inflateSync(Buffer.concat(idat.map((p) => Buffer.from(p))));
  const linhaBytes = width * canais;
  const expected = height * (linhaBytes + 1);
  if (bruto.length < expected)
    throw new Error(
      `PNG truncado: ${bruto.length} bytes de pixel, expected ${expected}`,
    );

  // Desfaz os filtros por linha (None/Sub/Up/Average/Paeth).
  const linhas = new Uint8Array(height * linhaBytes);
  for (let y = 0; y < height; y++) {
    const filterOf = bruto[y * (linhaBytes + 1)] ?? 0;
    const origin = y * (linhaBytes + 1) + 1;
    const destination = y * linhaBytes;
    for (let x = 0; x < linhaBytes; x++) {
      const cru = bruto[origin + x] ?? 0;
      const esquerda =
        x >= canais ? (linhas[destination + x - canais] ?? 0) : 0;
      const acima = y > 0 ? (linhas[destination - linhaBytes + x] ?? 0) : 0;
      const diagonal =
        y > 0 && x >= canais
          ? (linhas[destination - linhaBytes + x - canais] ?? 0)
          : 0;
      let value: number;
      switch (filterOf) {
        case 0:
          value = cru;
          break;
        case 1:
          value = cru + esquerda;
          break;
        case 2:
          value = cru + acima;
          break;
        case 3:
          value = cru + Math.floor((esquerda + acima) / 2);
          break;
        case 4: {
          const p = esquerda + acima - diagonal;
          const pa = Math.abs(p - esquerda);
          const pb = Math.abs(p - acima);
          const pc = Math.abs(p - diagonal);
          value =
            cru +
            (pa <= pb && pa <= pc ? esquerda : pb <= pc ? acima : diagonal);
          break;
        }
        default:
          throw new Error(`PNG com filterOf de linha ${filterOf} desconhecido`);
      }
      linhas[destination + x] = value & 0xff;
    }
  }

  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * canais;
    const d = i * 4;
    if (colorType === 6) {
      pixels.set(linhas.subarray(o, o + 4), d);
    } else if (colorType === 2) {
      pixels[d] = linhas[o] ?? 0;
      pixels[d + 1] = linhas[o + 1] ?? 0;
      pixels[d + 2] = linhas[o + 2] ?? 0;
      pixels[d + 3] = 255;
    } else if (colorType === 0) {
      const cinza = linhas[o] ?? 0;
      pixels[d] = cinza;
      pixels[d + 1] = cinza;
      pixels[d + 2] = cinza;
      pixels[d + 3] = 255;
    } else if (colorType === 4) {
      const cinza = linhas[o] ?? 0;
      pixels[d] = cinza;
      pixels[d + 1] = cinza;
      pixels[d + 2] = cinza;
      pixels[d + 3] = linhas[o + 1] ?? 255;
    } else {
      const index = linhas[o] ?? 0;
      pixels[d] = paleta?.[index * 3] ?? 0;
      pixels[d + 1] = paleta?.[index * 3 + 1] ?? 0;
      pixels[d + 2] = paleta?.[index * 3 + 2] ?? 0;
      pixels[d + 3] = transparencia?.[index] ?? 255;
    }
  }
  return { width, height, pixels };
}

/** true se os bytes começam com a signature PNG. */
export function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71
  );
}
