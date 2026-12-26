// PDF vetorial mínimo, sem dependência: páginas com retângulos e
// texto Helvetica (WinAnsi). Serve pra paleta de cores e pro
// relatório de análise — o mesmo formato simples que os
// concorrentes entregam, gerado aqui.

export interface PaginaPdf {
  largura: number;
  altura: number;
  // Operadores de conteúdo já montados (coordenada PDF: origem
  // embaixo). Use os helpers abaixo pra não errar o eixo.
  conteudo: string;
}

function escaparTexto(texto: string): string {
  return texto
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\xff]/g, "-");
}

const num = (valor: number): string =>
  Number.isInteger(valor)
    ? String(valor)
    : valor.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");

export function retanguloPdf(
  paginaAltura: number,
  x: number,
  yTopo: number,
  largura: number,
  altura: number,
  cor: { r: number; g: number; b: number },
): string {
  const y = paginaAltura - yTopo - altura;
  return `${num(cor.r)} ${num(cor.g)} ${num(cor.b)} rg\n${num(x)} ${num(y)} ${num(largura)} ${num(altura)} re f\n`;
}

export function textoPdf(
  paginaAltura: number,
  x: number,
  yTopo: number,
  tamanho: number,
  cor: { r: number; g: number; b: number },
  texto: string,
): string {
  const y = paginaAltura - yTopo;
  return (
    `${num(cor.r)} ${num(cor.g)} ${num(cor.b)} rg\n` +
    `BT /F1 ${num(tamanho)} Tf ${num(x)} ${num(y)} Td (${escaparTexto(texto)}) Tj ET\n`
  );
}

export function gerarPdf(paginas: PaginaPdf[]): Buffer {
  const objetos: string[] = [];
  const filhos = paginas.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  objetos.push("<< /Type /Catalog /Pages 2 0 R >>");
  objetos.push(`<< /Type /Pages /Kids [${filhos}] /Count ${paginas.length} >>`);
  const fonteId = 3 + paginas.length * 2;
  paginas.forEach((pagina, i) => {
    const conteudoId = 4 + i * 2;
    objetos.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pagina.largura)} ${num(pagina.altura)}] ` +
        `/Contents ${conteudoId} 0 R /Resources << /Font << /F1 ${fonteId} 0 R >> >> >>`,
    );
    objetos.push(
      `<< /Length ${Buffer.byteLength(pagina.conteudo, "latin1")} >>\nstream\n${pagina.conteudo}endstream`,
    );
  });
  objetos.push(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  );

  let pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objetos.forEach((objeto, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf +=
    `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\n` +
    `startxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

// Relatório em texto: quebra linhas, pagina em A4 com margem.
export function pdfDeTexto(titulo: string, linhas: string[]): Buffer {
  const largura = 595;
  const altura = 842;
  const margem = 48;
  const paginas: PaginaPdf[] = [];
  let conteudo = "";
  let y = margem + 10;
  const novaPagina = () => {
    paginas.push({ largura, altura, conteudo });
    conteudo = "";
    y = margem + 10;
  };
  conteudo += textoPdf(
    altura,
    margem,
    y,
    18,
    { r: 0.06, g: 0.09, b: 0.16 },
    titulo,
  );
  y += 30;
  for (const bruta of linhas) {
    const ehTitulo = /^#{1,3} /.test(bruta);
    const texto = bruta
      .replace(/^#{1,3} /, "")
      .replace(/\*\*/g, "")
      .replace(/`/g, "");
    const tamanho = ehTitulo ? 13 : 10;
    const maxCaracteres = ehTitulo ? 64 : 92;
    const pedacos: string[] = [];
    let atual = "";
    for (const palavra of texto.split(" ")) {
      if (`${atual} ${palavra}`.trim().length > maxCaracteres && atual) {
        pedacos.push(atual);
        atual = palavra;
      } else atual = `${atual} ${palavra}`.trim();
    }
    pedacos.push(atual);
    for (const pedaco of pedacos) {
      if (y > altura - margem) novaPagina();
      if (pedaco)
        conteudo += textoPdf(
          altura,
          margem,
          y,
          tamanho,
          ehTitulo
            ? { r: 0.06, g: 0.09, b: 0.16 }
            : { r: 0.15, g: 0.15, b: 0.18 },
          pedaco,
        );
      y += ehTitulo ? 20 : 14;
    }
    if (ehTitulo) y += 4;
  }
  paginas.push({ largura, altura, conteudo });
  return gerarPdf(paginas);
}
