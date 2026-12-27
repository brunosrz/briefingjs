// PDF vetorial mínimo escrito à mão, sem dependência: páginas com
// retângulos preenchidos e texto Helvetica (WinAnsi). É o suficiente
// para a grade da paleta e para o relatório de análise, e o arquivo
// abre em qualquer leitor porque só usa operadores básicos do PDF.

export interface PdfPage {
  width: number;
  height: number;
  // Operadores de conteúdo já montados, em coordenada PDF (origem
  // no canto inferior esquerdo). Os helpers abaixo recebem y a
  // partir do topo e fazem a conversão.
  content: string;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

// Número no formato que o PDF aceita: sem zeros à toa no fim.
function fmt(value: number): string {
  const fixed = value.toFixed(3);
  return fixed.includes(".")
    ? fixed.replace(/0+$/, "").replace(/\.$/, "")
    : fixed;
}

// Texto literal do PDF: escapa os delimitadores e troca o que não
// cabe em WinAnsi/latin1 por "-". Acentos do português (ç, ã, é...)
// têm o mesmo código em latin1, então sobrevivem.
function escapeText(text: string): string {
  let out = "";
  for (const char of text) {
    if (char === "\\" || char === "(" || char === ")") out += `\\${char}`;
    else if (char >= " " && char <= "ÿ") out += char;
    else out += "-";
  }
  return out;
}

function fillColor(color: Rgb): string {
  return `${fmt(color.r)} ${fmt(color.g)} ${fmt(color.b)} rg\n`;
}

// Retângulo preenchido; yTop é a distância do topo da página.
export function pdfRect(
  pageHeight: number,
  x: number,
  yTop: number,
  width: number,
  height: number,
  color: Rgb,
): string {
  const y = pageHeight - yTop - height;
  return `${fillColor(color)}${fmt(x)} ${fmt(y)} ${fmt(width)} ${fmt(height)} re f\n`;
}

// Linha de texto; yTop é a linha de base medida a partir do topo.
export function pdfText(
  pageHeight: number,
  x: number,
  yTop: number,
  size: number,
  color: Rgb,
  text: string,
): string {
  const y = pageHeight - yTop;
  return (
    fillColor(color) +
    `BT /F1 ${fmt(size)} Tf ${fmt(x)} ${fmt(y)} Td (${escapeText(text)}) Tj ET\n`
  );
}

// Monta o arquivo: catálogo, árvore de páginas, um par página/
// conteúdo por página e a fonte compartilhada no fim. Os offsets
// da xref são em bytes latin1, por isso a contagem usa Buffer.
export function generatePdf(pages: PdfPage[]): Buffer {
  const fontId = 3 + pages.length * 2;
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages
      .map((_, index) => `${3 + index * 2} 0 R`)
      .join(" ")}] /Count ${pages.length} >>`,
  ];
  pages.forEach((page, index) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R ` +
        `/MediaBox [0 0 ${fmt(page.width)} ${fmt(page.height)}] ` +
        `/Contents ${4 + index * 2} 0 R ` +
        `/Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
      `<< /Length ${Buffer.byteLength(page.content, "latin1")} >>\n` +
        `stream\n${page.content}endstream`,
    );
  });
  objects.push(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica " +
      "/Encoding /WinAnsiEncoding >>",
  );

  const chunks: string[] = ["%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"];
  const offsets: number[] = [];
  let length = Buffer.byteLength(chunks[0] ?? "", "latin1");
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = `${index + 1} 0 obj\n${body}\nendobj\n`;
    chunks.push(chunk);
    length += Buffer.byteLength(chunk, "latin1");
  });
  const xrefAt = length;
  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets)
    chunks.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefAt}\n%%EOF\n`,
  );
  return Buffer.from(chunks.join(""), "latin1");
}

// Quebra uma linha em pedaços que cabem na largura, palavra a
// palavra; palavra maior que a linha é cortada no limite.
function wrapLine(text: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    while (rest.length > maxChars) {
      if (current) pieces.push(current);
      pieces.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
      current = "";
    }
    if (!current) current = rest;
    else if (current.length + 1 + rest.length <= maxChars)
      current = `${current} ${rest}`;
    else {
      pieces.push(current);
      current = rest;
    }
  }
  pieces.push(current);
  return pieces;
}

const A4 = { width: 595, height: 842 };
const MARGIN = 48;
const INK: Rgb = { r: 0.06, g: 0.09, b: 0.16 };
const BODY: Rgb = { r: 0.15, g: 0.15, b: 0.18 };

// Relatório de texto paginado em A4: título grande na primeira
// página, linhas markdown (# vira subtítulo, ** e ` somem) com
// quebra e paginação automática.
export function textPdf(title: string, lines: string[]): Buffer {
  const pages: PdfPage[] = [];
  let content = "";
  let y = MARGIN + 10;

  const flushPage = (): void => {
    pages.push({ ...A4, content });
    content = "";
    y = MARGIN + 10;
  };
  const drawLine = (text: string, size: number, color: Rgb): void => {
    if (y > A4.height - MARGIN) flushPage();
    if (text) content += pdfText(A4.height, MARGIN, y, size, color, text);
  };

  drawLine(title, 18, INK);
  y += 30;
  for (const raw of lines) {
    const heading = /^#{1,3}\s/.test(raw);
    const clean = raw
      .replace(/^#{1,3}\s/, "")
      .replace(/\*\*/g, "")
      .replace(/`/g, "");
    const size = heading ? 13 : 10;
    for (const piece of wrapLine(clean, heading ? 64 : 92)) {
      drawLine(piece, size, heading ? INK : BODY);
      y += heading ? 20 : 14;
    }
    if (heading) y += 4;
  }
  flushPage();
  return generatePdf(pages);
}
