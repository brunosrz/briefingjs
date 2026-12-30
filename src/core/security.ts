// Segurança dos artifacts emitidos: o .fig/bundle/prova/relatório
// vão pra mão de designer, cliente e repositório — segredo que
// vazou do build (env, token em CSS/JS capturado, URL com senha)
// não pode ir junto. Achado nunca expõe o valor: só tipo, arquivo,
// linha e tamanho. Asset sem origem conhecida é achado de licença
// bloqueante configurável: imagem/SVG/fonte sem procedência não
// entra no Figma como se fosse do projeto.

import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { brotliDecompressSync, inflateRawSync, inflateSync } from "node:zlib";

export type SecretKind =
  | "aws-access-key"
  | "github-token"
  | "private-key"
  | "bearer-token"
  | "password-in-url"
  | "env-leak"
  | "generic-secret-assignment"
  | "jwt"
  | "stripe-key"
  | "slack-token"
  | "google-api-key"
  | "npm-token"
  | "asset-license";

export interface SecurityFinding {
  kind: SecretKind;
  severity: "blocking" | "warning";
  path: string;
  line: number | null;
  message: string;
  /** Descrição redigida: tipo + tamanho, nunca o valor. */
  redacted: string;
  /**
   * Onde o padrão foi enxergado: bytes crus, texto decodificado do
   * formato (.fig via readFig, .aco UTF-16BE, PDF Tj, metadado JPG)
   * ou fonte anterior à rasterização (SVG da paleta -> JPG).
   */
  via?: "raw" | "decoded" | "source";
}

export interface ArtifactInput {
  path: string;
  /**
   * Conteúdo em memória (artefato pequeno) OU arquivo no disco
   * (artefato grande: bundle/reference de centenas de MB são lidos
   * um por vez na varredura, nunca retidos todos juntos).
   */
  content?: string | Uint8Array;
  filePath?: string;
  /**
   * Textos já decodificados por quem conhece o formato (ex.: strings
   * do .fig relido com readFig). A varredura soma os decodificados
   * que ela mesma sabe extrair (.aco/.pdf/.jpg) — segredo que só
   * aparece depois de decodificar não escapa.
   */
  decodedTexts?: string[];
  /** Fonte textual anterior à rasterização (ex.: SVG que virou JPG). */
  sourceText?: string;
}

/** Como a procedência do asset foi estabelecida — nunca inventada. */
export type AssetClassification =
  | "declared"
  | "project-file"
  | "generated"
  | "embedded"
  | "remote"
  | "font-reference"
  | "system"
  | "unknown";

export interface AssetInput {
  id?: string;
  path?: string;
  src?: string;
  name?: string;
  /** imagem | fonte | background | icone | outro (rótulo livre). */
  kind?: string;
  origin?: string;
  license?: string;
  source?: string;
  /** Licença conhecida mas que proíbe redistribuir (ex.: uso interno). */
  redistributable?: boolean;
  /**
   * Evidência observada na coleta (arquivo no projeto/output, canvas
   * renderizado, declaração na config...). Sem evidência nem
   * declaração, a classificação é unknown/remote e bloqueia.
   */
  evidence?: string;
  classification?: AssetClassification;
  /**
   * false = só referência (nome de fonte no .fig, sem arquivo
   * embutido): desconhecido vira aviso, não bloqueio de
   * redistribuição — não há bytes pra redistribuir.
   */
  embedded?: boolean;
}

export interface ClassifiedAsset extends AssetInput {
  classification: AssetClassification;
  originKnown: boolean;
  licenseKnown: boolean;
  evidence: string;
}

export interface SecurityOptions {
  /** Asset sem origem/licença conhecida: bloqueia (padrão), avisa ou ignora. */
  unknownAsset?: "blocking" | "warning" | "ignore";
  /** Caminhos isentos (ex.: fixture de teste declared). */
  allowPaths?: string[];
}

export interface SecurityReport {
  ok: boolean;
  findings: SecurityFinding[];
  scannedFiles: number;
  scannedBytes: number;
  /** Conjunto exato varrido (ordenado): manifesto/bundle/reference/
   * compare-report inclusos — quem emite confere com assertScannedPaths. */
  scannedPaths: string[];
  /** Assets classificados por evidência (origem nunca inventada). */
  assets: ClassifiedAsset[];
  blocking: number;
  warnings: number;
  /** true quando algum achado bloqueia entregar/redistribuir o artefato. */
  redistributionBlocked: boolean;
}

const PLACEHOLDER =
  /^(x+|\*+|example|exemplo|changeme|placeholder|your[-_]|<[^>]*>|\$\{[^}]*\}|process\.env|import\.meta\.env|null|undefined|true|false|\d+)$/i;

interface Pattern {
  kind: SecretKind;
  regex: RegExp;
  describe: (m: RegExpMatchArray) => string;
}

const PATTERNS: Pattern[] = [
  {
    kind: "aws-access-key",
    regex: /(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    describe: (m) => `chave AWS (${m[0].length} chars, value omitido)`,
  },
  {
    kind: "github-token",
    regex:
      /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    describe: (m) => `token GitHub (${m[0].length} chars, value omitido)`,
  },
  {
    kind: "private-key",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g,
    describe: () => "block de chave privada PEM (value omitido)",
  },
  {
    kind: "bearer-token",
    regex: /\bBearer\s+([A-Za-z0-9._~+/=-]{16,})/g,
    describe: (m) =>
      `Bearer token (${(m[1] ?? "").length} chars, value omitido)`,
  },
  {
    kind: "password-in-url",
    regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:([^\s/@]{3,})@/gi,
    describe: (m) =>
      `senha embutida em URL (${(m[1] ?? "").length} chars, value omitido)`,
  },
  {
    kind: "generic-secret-assignment",
    regex:
      /\b(?:api[_-]?key|apikey|secret|token|password|passwd|senha|client[_-]?secret|access[_-]?key)\b\s*[:=]\s*["']([^"'\s]{8,})["']/gi,
    describe: (m) =>
      `atribuição de segredo (${(m[1] ?? "").length} chars, value omitido)`,
  },
  {
    kind: "jwt",
    regex: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    describe: (m) => `JWT (${m[0].length} chars, value omitido)`,
  },
  {
    kind: "stripe-key",
    regex: /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
    describe: (m) => `chave Stripe (${m[0].length} chars, value omitido)`,
  },
  {
    kind: "slack-token",
    regex: /xox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    describe: (m) => `token Slack (${m[0].length} chars, value omitido)`,
  },
  {
    kind: "google-api-key",
    regex: /AIza[A-Za-z0-9_-]{35}\b/g,
    describe: (m) =>
      `chave de API Google (${m[0].length} chars, value omitido)`,
  },
  {
    kind: "npm-token",
    regex: /npm_[A-Za-z0-9]{36}\b/g,
    describe: (m) => `token npm (${m[0].length} chars, value omitido)`,
  },
];

const ENV_KEY =
  /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH)[A-Z0-9_]*)\s*=\s*(\S.*)$/;

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++)
    if (text[i] === "\n") line++;
  return line;
}

function isPlaceholder(value: string): boolean {
  const v = value.trim().replace(/^["']|["']$/g, "");
  return PLACEHOLDER.test(v) || v.includes("${") || v.startsWith("process.env");
}

// ---------------------------------------------------------------------------
// Decodificação por formato: o segredo pode não existir nos bytes
// crus e existir no texto que o formato carrega — nome de cor em
// UTF-16BE no .aco, string escapada/quebrada em operadores Tj/TJ no
// PDF, metadado APPn/COM no JPG, strings do .fig relido (quem emite
// passa via decodedTexts, com readFig). Varredura que só olha byte
// cru chama isso de limpo; aqui não.
// ---------------------------------------------------------------------------

function utf16be(bytes: Uint8Array, inicio: number, chars: number): string {
  let text = "";
  for (let i = 0; i < chars; i++) {
    const hi = bytes[inicio + i * 2] ?? 0;
    const lo = bytes[inicio + i * 2 + 1] ?? 0;
    text += String.fromCharCode((hi << 8) | lo);
  }
  return text.replace(/\0+$/, "");
}

/** Nomes da seção v2 do .aco (UTF-16BE com \0), na ordem do arquivo. */
export function decodeAcoNames(bytes: Uint8Array): string[] {
  const nomes: string[] = [];
  const u16 = (i: number) => ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
  const u32 = (i: number) =>
    ((bytes[i] ?? 0) << 24) |
    ((bytes[i + 1] ?? 0) << 16) |
    ((bytes[i + 2] ?? 0) << 8) |
    (bytes[i + 3] ?? 0);
  let pos = 0;
  for (let secao = 0; secao < 2 && pos + 4 <= bytes.length; secao++) {
    const version = u16(pos);
    const total = u16(pos + 2);
    pos += 4;
    for (let i = 0; i < total; i++) {
      pos += 10; // espaço de color + 4 canais de 16 bits
      if (version === 2) {
        if (pos + 4 > bytes.length) return nomes;
        const chars = u32(pos);
        pos += 4;
        if (chars > 0 && chars < 100_000 && pos + chars * 2 <= bytes.length)
          nomes.push(utf16be(bytes, pos, chars));
        pos += chars * 2;
      }
      if (pos > bytes.length) return nomes;
    }
  }
  return nomes;
}

function unescapePdfString(bruto: string): string {
  return bruto.replace(
    /\\([nrtbf()\\]|[0-7]{1,3}|\r?\n|.)/g,
    (_m, esc: string) => {
      switch (esc) {
        case "n":
          return "\n";
        case "r":
          return "\r";
        case "t":
          return "\t";
        case "b":
          return "\b";
        case "f":
          return "\f";
        case "(":
          return "(";
        case ")":
          return ")";
        case "\\":
          return "\\";
        default:
          if (/^[0-7]+$/.test(esc))
            return String.fromCharCode(parseInt(esc, 8));
          if (/^\r?\n$/.test(esc)) return "";
          return esc;
      }
    },
  );
}

/**
 * Texto dos operadores Tj/TJ/'/" do PDF: strings literais com
 * unescape e hexadecimais, unidas na ordem — segredo quebrado em
 * dois Tj ou escapado com \( \) \101 volta a ser um texto só.
 * Também devolve as strings soltas (metadado /Title etc.).
 */
function pdfStringsOf(bruto: string): string[] {
  const texts: string[] = [];
  const strings: string[] = [];
  // String literal PDF: parênteses aninhados e escapes.
  const literal = (inicio: number): { text: string; fim: number } => {
    let profundidade = 1;
    let atual = "";
    for (let i = inicio + 1; i < bruto.length; i++) {
      const c = bruto[i] ?? "";
      if (c === "\\") {
        atual += bruto.slice(i, i + 2);
        i++;
      } else if (c === "(") {
        profundidade++;
        atual += c;
      } else if (c === ")") {
        profundidade--;
        if (profundidade === 0)
          return { text: unescapePdfString(atual), fim: i };
        atual += c;
      } else atual += c;
    }
    return { text: unescapePdfString(atual), fim: bruto.length };
  };
  let unido = "";
  // Só entra na união se é operando de Tj/TJ/'/" (logo depois).
  // Comentário `%...` vale como espaço entre tokens e o array
  // do TJ não exige kerning entre strings: `[(a) (b)] TJ`,
  // `[(a) +120 (b)] TJ` e `(a) %x\n Tj` passavam limpos com o
  // segredo quebrado em duas strings mostradas em sequência.
  const shownAfter = (fim: number): boolean => {
    let i = fim + 1;
    for (;;) {
      while (i < bruto.length && /\s/.test(bruto[i] ?? "")) i++;
      if (bruto[i] !== "%") break;
      while (i < bruto.length && bruto[i] !== "\n" && bruto[i] !== "\r") i++;
    }
    const depois = bruto
      .slice(i, i + 256)
      .replace(/%[^\n\r]*(?:\r\n|\n|\r|$)/g, " ");
    return (
      /^(?:Tj(?![A-Za-z0-9])|'|")/.test(depois) ||
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:\(|<(?!<))/.test(depois) ||
      /^(?:\(|<(?!<))/.test(depois) ||
      (unido !== "" && /^\]\s*TJ(?![A-Za-z0-9])/.test(depois))
    );
  };
  for (let i = 0; i < bruto.length; i++) {
    const c = bruto[i];
    if (c === "(") {
      const { text, fim } = literal(i);
      strings.push(text);
      if (shownAfter(fim)) unido += text;
      i = fim;
    } else if (c === "<" && bruto[i + 1] !== "<") {
      const fim = bruto.indexOf(">", i);
      if (fim > i) {
        const hex = bruto.slice(i + 1, fim).replace(/\s+/g, "");
        if (/^[0-9a-fA-F]+$/.test(hex)) {
          // Hex ímpar completa com 0 à direita (regra do PDF):
          // sem isso, `<...0> Tj` passava sem decodificar.
          const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
          let text = "";
          for (let j = 0; j < padded.length; j += 2)
            text += String.fromCharCode(parseInt(padded.slice(j, j + 2), 16));
          // UTF-16BE com BOM é o metadado padrão do PDF.
          if (text.startsWith("\xfe\xff")) {
            let decodificado = "";
            for (let j = 2; j + 1 < text.length; j += 2)
              decodificado += String.fromCharCode(
                (text.charCodeAt(j) << 8) | text.charCodeAt(j + 1),
              );
            text = decodificado;
          }
          strings.push(text);
          if (shownAfter(fim)) unido += text;
        }
        i = fim;
      }
    }
  }
  if (unido) texts.push(unido);
  texts.push(...strings);
  return texts;
}

type PdfFilter =
  | "FlateDecode"
  | "LZWDecode"
  | "ASCII85Decode"
  | "ASCIIHexDecode"
  | "RunLengthDecode"
  | "DCTDecode"
  | "Crypt";

const PDF_FILTER_ALIASES: ReadonlyMap<string, PdfFilter> = new Map([
  ["FlateDecode", "FlateDecode"],
  ["Fl", "FlateDecode"],
  ["LZWDecode", "LZWDecode"],
  ["LZW", "LZWDecode"],
  ["ASCII85Decode", "ASCII85Decode"],
  ["A85", "ASCII85Decode"],
  ["ASCIIHexDecode", "ASCIIHexDecode"],
  ["AHx", "ASCIIHexDecode"],
  ["RunLengthDecode", "RunLengthDecode"],
  ["RL", "RunLengthDecode"],
  ["DCTDecode", "DCTDecode"],
  ["DCT", "DCTDecode"],
  ["Crypt", "Crypt"],
]);

function decodeAscii85(data: Uint8Array): Uint8Array | null {
  const text = new TextDecoder("latin1")
    .decode(data)
    .replace(/^<~/, "")
    .replace(/~>[\s\S]*$/, "");
  const out: number[] = [];
  let group: number[] = [];
  const flush = (partial: boolean): boolean => {
    if (group.length === 0) return true;
    if (partial && group.length === 1) return false;
    const padded = [...group];
    while (padded.length < 5) padded.push(84);
    let value = 0;
    for (const digit of padded) value = value * 85 + digit;
    if (value > 0xffffffff) return false;
    const bytes = [
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    ];
    out.push(...bytes.slice(0, partial ? group.length - 1 : 4));
    group = [];
    return true;
  };
  for (const char of text) {
    if (/\s/.test(char)) continue;
    if (char === "z" && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    const digit = char.charCodeAt(0) - 33;
    if (digit < 0 || digit > 84) return null;
    group.push(digit);
    if (group.length === 5 && !flush(false)) return null;
  }
  return flush(true) ? Uint8Array.from(out) : null;
}

function decodeAsciiHex(data: Uint8Array): Uint8Array | null {
  const text = new TextDecoder("latin1").decode(data).split(">")[0] ?? "";
  const hex = text.replace(/\s+/g, "");
  if (!/^[0-9a-fA-F]*$/.test(hex)) return null;
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function decodeRunLength(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < data.length; ) {
    const length = data[i] ?? 128;
    i++;
    if (length === 128) break;
    if (length < 128) {
      out.push(...data.subarray(i, i + length + 1));
      i += length + 1;
    } else {
      const byte = data[i] ?? 0;
      i++;
      for (let j = 0; j < 257 - length; j++) out.push(byte);
    }
  }
  return Uint8Array.from(out);
}

/**
 * LZW do PDF: códigos MSB-first de 9 a 12 bits, clear=256,
 * EOD=257, tabela a partir de 258. EarlyChange=1 (padrão) alarga
 * o código um passo antes do limite; =0 alarga no limite.
 * Teto de saída contra zip bomb, igual ao Flate.
 */
function decodeLzw(data: Uint8Array, earlyChange: number): Uint8Array | null {
  const maxOutput = 64 * 1024 * 1024;
  const out: number[] = [];
  let table: Uint8Array[] = [];
  let codeLength = 9;
  let previous: Uint8Array | null = null;
  const reset = (): void => {
    table = Array.from({ length: 256 }, (_, i) => Uint8Array.of(i));
    table.push(new Uint8Array(), new Uint8Array()); // 256/257 reservados
    codeLength = 9;
    previous = null;
  };
  reset();
  let bitBuffer = 0;
  let bitCount = 0;
  let pos = 0;
  for (;;) {
    while (bitCount < codeLength && pos < data.length) {
      bitBuffer = (bitBuffer << 8) | (data[pos] ?? 0);
      pos++;
      bitCount += 8;
    }
    if (bitCount < codeLength) break;
    bitCount -= codeLength;
    const code = (bitBuffer >> bitCount) & ((1 << codeLength) - 1);
    bitBuffer &= (1 << bitCount) - 1;
    if (code === 256) {
      reset();
      continue;
    }
    if (code === 257) break;
    let entry: Uint8Array;
    if (code < table.length) {
      entry = table[code] ?? new Uint8Array();
    } else if (code === table.length && previous !== null) {
      entry = Uint8Array.of(...previous, previous[0] ?? 0);
    } else return null;
    for (const byte of entry) out.push(byte);
    if (out.length > maxOutput) return null;
    if (previous !== null && table.length < 4096) {
      table.push(Uint8Array.of(...previous, entry[0] ?? 0));
      if (codeLength < 12 && table.length === (1 << codeLength) - earlyChange)
        codeLength++;
    }
    previous = entry;
  }
  return Uint8Array.from(out);
}

interface PdfDecodeParms {
  predictor: number;
  columns: number;
  colors: number;
  bitsPerComponent: number;
  earlyChange: number;
  /** /Name do Crypt: "Identity" (ou ausente) não cifra nada. */
  cryptName: string | null;
}

/**
 * Objetos indiretos do PDF (`n g obj ... endobj`) por "n g":
 * /Filter, /DecodeParms e /Length podem ser referência
 * (`5 0 R`) em vez de valor direto — produtor real faz isso e
 * a varredura chamava o stream de limpo sem decodificar nada.
 * Revisão incremental sobrescreve: a última ocorrência vence.
 * Objeto dentro de object stream comprimido entra pela
 * segunda passada de `decodePdfStreams`.
 */
function pdfIndirectObjects(bruto: string): ReadonlyMap<string, string> {
  const objects = new Map<string, string>();
  for (const match of bruto.matchAll(
    /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)endobj/g,
  )) {
    const body = match[3] ?? "";
    // Stream binário pode conter "endobj" falso; pro valor
    // indireto só interessa o que vem antes do stream.
    const streamAt = body.search(/\bstream(?:\r\n|\n|\r)/);
    objects.set(
      `${match[1]} ${match[2]}`,
      normalizePdfSyntax(streamAt >= 0 ? body.slice(0, streamAt) : body).trim(),
    );
  }
  return objects;
}

/**
 * Sintaxe do dicionário/objeto normalizada antes de casar
 * chave e valor: nome PDF aceita escape hexadecimal
 * (`/Flate#44ecode` é `/FlateDecode`, `/F#69lter` é
 * `/Filter`) e comentário `%...` vale como espaço entre
 * tokens — com qualquer um dos dois, o stream passava limpo
 * sem decodificar nada. String literal é copiada intacta (o
 * `%` e o `/nome#xx` dentro dela são conteúdo, não sintaxe)
 * e NUL, que é espaço no PDF, vira espaço comum.
 */
function normalizePdfSyntax(text: string): string {
  const delimiters = " \t\r\n\f\0()<>[]{}/%";
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (char === "(") {
      let depth = 0;
      for (; i < text.length; i++) {
        const inner = text[i] ?? "";
        out += inner;
        if (inner === "\\") {
          out += text[i + 1] ?? "";
          i++;
        } else if (inner === "(") depth++;
        else if (inner === ")") {
          depth--;
          if (depth === 0) break;
        }
      }
    } else if (char === "%") {
      while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i++;
      out += " ";
      i--; // a quebra de linha entra na próxima volta
    } else if (char === "/") {
      let name = "";
      i++;
      for (; i < text.length; i++) {
        const inner = text[i] ?? "";
        if (delimiters.includes(inner)) break;
        name += inner;
      }
      i--; // o delimitador entra na próxima volta
      out += `/${name.replace(/#([0-9a-fA-F]{2})/g, (_match, hex: string) =>
        String.fromCharCode(parseInt(hex, 16)),
      )}`;
    } else {
      out += char === "\0" ? " " : char;
    }
  }
  return out;
}

/**
 * Dicionário com o conteúdo aninhado apagado (mesmo tamanho):
 * chave só vale no nível de cima. `/Metadata << /Filter
 * /CCITTFaxDecode >> /Filter /FlateDecode` e `/Title (/Filter
 * /CCITTFaxDecode)` faziam a varredura casar a isca, chamar o
 * filtro de desconhecido e pular o stream inteiro. String
 * literal e hex string viram espaço; dicionário aninhado
 * (profundidade ≥ 2) também — a chave de cima fica, e o valor
 * se extrai do texto original na mesma posição.
 */
function pdfTopLevelMask(dict: string): string {
  const out = dict.split("");
  let depth = 0;
  for (let i = 0; i < dict.length; i++) {
    const char = dict[i] ?? "";
    const next = dict[i + 1] ?? "";
    if (char === "(") {
      let parens = 0;
      for (; i < dict.length; i++) {
        const inner = dict[i] ?? "";
        out[i] = " ";
        if (inner === "\\") {
          if (i + 1 < dict.length) out[i + 1] = " ";
          i++;
        } else if (inner === "(") parens++;
        else if (inner === ")") {
          parens--;
          if (parens === 0) break;
        }
      }
    } else if (char === "<" && next === "<") {
      depth++;
      if (depth >= 2) {
        out[i] = " ";
        out[i + 1] = " ";
      }
      i++;
    } else if (char === ">" && next === ">") {
      if (depth >= 2) {
        out[i] = " ";
        out[i + 1] = " ";
      }
      depth = Math.max(0, depth - 1);
      i++;
    } else if (char === "<") {
      // Hex string: conteúdo não é sintaxe.
      for (; i < dict.length; i++) {
        out[i] = " ";
        if (dict[i] === ">") break;
      }
    } else if (depth >= 2) {
      out[i] = " ";
    }
  }
  return out.join("");
}

/**
 * Valor composto (`<<...>>` ou `[...]`) balanceado a partir do
 * início do texto: regex não-gulosa parava no primeiro `>>`,
 * que é o do dicionário aninhado — `/DecodeParms << /X << /Y 1
 * >> /Predictor 15 >>` perdia o predictor e o stream inflado
 * era lixo sem o token. String literal/hex não conta chave.
 */
function pdfBalancedValue(text: string): string | undefined {
  const dict = text.startsWith("<<");
  if (!dict && !text.startsWith("[")) return undefined;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (char === "(") {
      let parens = 0;
      for (; i < text.length; i++) {
        const inner = text[i] ?? "";
        if (inner === "\\") i++;
        else if (inner === "(") parens++;
        else if (inner === ")") {
          parens--;
          if (parens === 0) break;
        }
      }
    } else if (char === "<" && next === "<") {
      if (dict) depth++;
      i++;
    } else if (char === ">" && next === ">") {
      if (dict) {
        depth--;
        if (depth === 0) return text.slice(0, i + 2);
      }
      i++;
    } else if (char === "<") {
      while (i < text.length && text[i] !== ">") i++;
    } else if (!dict && char === "[") depth++;
    else if (!dict && char === "]") {
      depth--;
      if (depth === 0) return text.slice(0, i + 1);
    }
  }
  return undefined;
}

/**
 * Valor de uma chave do nível de cima do dicionário: a chave
 * casa na máscara (isca aninhada/em string não conta) e o
 * valor sai do texto original a partir da mesma posição.
 * Chave duplicada vale a última, como o leitor lê:
 * `/Filter /CCITTFaxDecode /Filter /FlateDecode` fazia a
 * varredura casar a primeira, chamar de desconhecida e pular
 * o stream que o leitor infla. Valor `<<...>>`/`[...]` sai
 * balanceado, não até o primeiro fechamento aninhado.
 */
function pdfTopLevelField(
  dict: string,
  keyPattern: string,
  valuePattern: string,
): string | undefined {
  const mask = pdfTopLevelMask(dict);
  let value: string | undefined;
  for (const key of mask.matchAll(new RegExp(keyPattern, "g"))) {
    const rest = dict.slice((key.index ?? 0) + key[0].length);
    const trimmed = rest.replace(/^\s+/, "");
    const balanced =
      trimmed.startsWith("<<") || trimmed.startsWith("[")
        ? pdfBalancedValue(trimmed)
        : undefined;
    const matched =
      balanced ?? rest.match(new RegExp(`^\\s*(${valuePattern})`))?.[1];
    if (matched !== undefined) value = matched;
  }
  return value;
}

/** `5 0 R` vira o corpo do objeto; valor direto passa intacto. */
function resolvePdfReference(
  value: string,
  objects: ReadonlyMap<string, string>,
): string {
  const reference = value.trim().match(/^(\d+)\s+(\d+)\s+R$/);
  if (!reference) return value;
  return objects.get(`${reference[1]} ${reference[2]}`) ?? value;
}

/**
 * /DecodeParms do dicionário: um <<...>> pro filtro único ou
 * array alinhado à cadeia de filtros (null = sem parms).
 * Aceita a abreviação /DP e referência indireta no campo
 * inteiro ou em cada elemento do array.
 */
function pdfDecodeParms(
  dict: string,
  filterCount: number,
  objects: ReadonlyMap<string, string>,
): (PdfDecodeParms | null)[] {
  const rawField = pdfTopLevelField(
    dict,
    "/(?:DecodeParms|DP)(?![A-Za-z0-9])",
    "\\[[^\\]]*\\]|<<[\\s\\S]*?>>|\\d+\\s+\\d+\\s+R",
  );
  if (!rawField) return Array.from({ length: filterCount }, () => null);
  const field = resolvePdfReference(rawField, objects);
  // Elementos do array balanceados: `<<...>>` com dicionário
  // aninhado não pode truncar no primeiro `>>`.
  const arrayParts = (array: string): string[] => {
    const parts: string[] = [];
    let rest = array.slice(1);
    for (;;) {
      rest = rest.replace(/^\s+/, "");
      if (rest === "" || rest.startsWith("]")) return parts;
      const balanced = rest.startsWith("<<")
        ? pdfBalancedValue(rest)
        : undefined;
      const token = balanced ?? rest.match(/^(?:null|\d+\s+\d+\s+R)/)?.[0];
      if (!token) return parts;
      parts.push(resolvePdfReference(token, objects));
      rest = rest.slice(token.length);
    }
  };
  const parts = field.startsWith("[") ? arrayParts(field) : [field];
  // Número do parms também pode ser indireto (`/Predictor 7 0 R`,
  // `/Columns 7 0 R`): sem resolver, o predictor virava 7 (ou o
  // Columns virava 7) e o stream inflado era lixo sem o token.
  // Chave duplicada/aninhada segue a regra do nível de cima:
  // vale a última do topo, isca em subdicionário não conta.
  const numberOf = (text: string, name: string, fallback: number): number => {
    const raw = pdfTopLevelField(
      text,
      `/${name}(?![A-Za-z0-9])`,
      "\\d+(?:\\s+\\d+\\s+R)?",
    );
    if (!raw) return fallback;
    const resolved = resolvePdfReference(raw, objects).trim();
    return /^\d+$/.test(resolved) ? Number(resolved) : fallback;
  };
  const cryptNameOf = (text: string): string | null => {
    const raw = pdfTopLevelField(
      text,
      "/Name(?![A-Za-z0-9])",
      "\\/[A-Za-z0-9]+|\\d+\\s+\\d+\\s+R",
    );
    if (!raw) return null;
    const resolved = resolvePdfReference(raw, objects).trim();
    return resolved.match(/^\/([A-Za-z0-9]+)$/)?.[1] ?? null;
  };
  return Array.from({ length: filterCount }, (_, i) => {
    const part = parts[i];
    if (!part || part === "null") return null;
    return {
      predictor: numberOf(part, "Predictor", 1),
      columns: numberOf(part, "Columns", 1),
      colors: numberOf(part, "Colors", 1),
      bitsPerComponent: numberOf(part, "BitsPerComponent", 8),
      earlyChange: numberOf(part, "EarlyChange", 1),
      cryptName: cryptNameOf(part),
    };
  });
}

/**
 * Predictor do DecodeParms, aplicado depois de Flate/LZW:
 * 2 = diferença horizontal TIFF; 10–15 = PNG, cada linha com
 * byte de algoritmo explícito (None/Sub/Up/Average/Paeth).
 * Sem desfazer, o stream inflado é lixo e o token não existe
 * nem no decodificado.
 */
function applyPdfPredictor(
  data: Uint8Array,
  parms: PdfDecodeParms,
): Uint8Array | null {
  const { predictor, columns, colors, bitsPerComponent } = parms;
  if (predictor <= 1) return data;
  const rowLength = Math.ceil((colors * columns * bitsPerComponent) / 8);
  const bytesPerPixel = Math.max(1, Math.ceil((colors * bitsPerComponent) / 8));
  if (rowLength <= 0) return null;
  if (predictor === 2) {
    const out = Uint8Array.from(data);
    for (let row = 0; row * rowLength < out.length; row++) {
      const base = row * rowLength;
      for (let i = bytesPerPixel; i < rowLength; i++) {
        const at = base + i;
        if (at >= out.length) break;
        out[at] = ((out[at] ?? 0) + (out[at - bytesPerPixel] ?? 0)) & 0xff;
      }
    }
    return out;
  }
  if (predictor < 10 || predictor > 15) return null;
  const stride = rowLength + 1;
  const out = new Uint8Array(Math.ceil(data.length / stride) * rowLength);
  let written = 0;
  for (let start = 0; start < data.length; start += stride) {
    const algorithm = data[start] ?? 0;
    const row = data.subarray(start + 1, start + 1 + rowLength);
    const previousRow =
      written >= rowLength
        ? out.subarray(written - rowLength, written)
        : new Uint8Array(rowLength);
    for (let i = 0; i < row.length; i++) {
      const left =
        i >= bytesPerPixel ? (out[written + i - bytesPerPixel] ?? 0) : 0;
      const up = previousRow[i] ?? 0;
      const upLeft =
        i >= bytesPerPixel ? (previousRow[i - bytesPerPixel] ?? 0) : 0;
      let add = 0;
      if (algorithm === 1) add = left;
      else if (algorithm === 2) add = up;
      else if (algorithm === 3) add = Math.floor((left + up) / 2);
      else if (algorithm === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (algorithm !== 0) return null;
      out[written + i] = ((row[i] ?? 0) + add) & 0xff;
    }
    written += row.length;
  }
  return out.subarray(0, written);
}

/**
 * Streams do PDF decodificados pelos filtros declarados no
 * dicionário (/Filter único ou cadeia, ex.: ASCII85+Flate). PDF
 * de verdade comprime conteúdo e metadado XMP em FlateDecode:
 * sem inflar, token em Tj ou no XMP não existe nos bytes crus e
 * a varredura chamava o PDF de limpo. DCTDecode é JPG embutido:
 * o metadado dele entra pela mesma via do .jpg. Filtro não
 * decodificado aqui (CCITT/JBIG2/JPX) encerra aquele stream —
 * os bytes crus seguem varridos pela via raw. Teto de saída
 * contra zip bomb.
 */
interface PdfDecodedStream {
  dict: string;
  text: string;
  data: Uint8Array;
}

/** Nomes de filtro do campo (direto, array ou indireto). */
function pdfFiltersOf(
  rawField: string,
  objects: ReadonlyMap<string, string>,
): PdfFilter[] | null {
  const filterField = resolvePdfReference(rawField, objects).replace(
    /\d+\s+\d+\s+R/g,
    (reference) => resolvePdfReference(reference, objects),
  );
  const filters: PdfFilter[] = [];
  for (const name of filterField.matchAll(/\/([A-Za-z0-9]+)/g)) {
    const filter = PDF_FILTER_ALIASES.get(name[1] ?? "");
    if (!filter) return null;
    filters.push(filter);
  }
  return filters.length > 0 ? filters : null;
}

/** Cadeia de filtros sobre os bytes; null = não decodificou. */
function applyPdfFilterChain(
  input: Uint8Array,
  filters: readonly PdfFilter[],
  parms: readonly (PdfDecodeParms | null)[],
  texts: string[],
): Uint8Array | null {
  let data: Uint8Array | null = input;
  for (const [index, filter] of filters.entries()) {
    if (data === null) break;
    const filterParms = parms[index] ?? null;
    if (filter === "FlateDecode") {
      const opts = { maxOutputLength: 64 * 1024 * 1024 };
      try {
        data = inflateSync(data, opts);
      } catch {
        try {
          data = inflateRawSync(data, opts);
        } catch {
          data = null;
        }
      }
      if (data !== null && filterParms)
        data = applyPdfPredictor(data, filterParms);
    } else if (filter === "LZWDecode") {
      data = decodeLzw(data, filterParms?.earlyChange ?? 1);
      if (data !== null && filterParms)
        data = applyPdfPredictor(data, filterParms);
    } else if (filter === "ASCII85Decode") data = decodeAscii85(data);
    else if (filter === "ASCIIHexDecode") data = decodeAsciiHex(data);
    else if (filter === "RunLengthDecode") data = decodeRunLength(data);
    else if (filter === "DCTDecode") {
      texts.push(...decodeJpegMetadata(data));
      data = null;
    } else if (filter === "Crypt") {
      // Crypt Identity (nome ausente = Identity) não cifra:
      // é só um elo da cadeia. Outro nome é filtro de cifra
      // de verdade, que a varredura não desfaz — encerra o
      // stream e os bytes crus seguem pela via raw.
      const cryptName = filterParms?.cryptName ?? null;
      if (cryptName !== null && cryptName !== "Identity") data = null;
    }
  }
  return data;
}

/** Texto decodificado + strings Tj/TJ + UTF-16 com BOM. */
function pdfDecodedTexts(data: Uint8Array): string[] {
  const text = new TextDecoder("latin1").decode(data);
  const texts = [text, ...pdfStringsOf(text)];
  if (data[0] === 0xfe && data[1] === 0xff)
    texts.push(new TextDecoder("utf-16be").decode(data));
  else if (data[0] === 0xff && data[1] === 0xfe)
    texts.push(new TextDecoder("utf-16le").decode(data));
  return texts;
}

/**
 * Imagem inline (`BI ... ID ... EI`) do content stream: o
 * dicionário usa abreviações da especificação (/F, /DP, /DL,
 * /Fl, /AHx...) e os dados comprimidos moram dentro do
 * stream de conteúdo, sem `obj`/`stream` próprios — token
 * dentro do Flate da imagem inline passava limpo. Sem /DL,
 * o fim é o `EI` precedido de espaço; candidato que não
 * decodifica tenta o próximo `EI` (dado binário pode conter
 * a sequência). Vale no content stream cru e no decodificado.
 */
function decodePdfInlineImages(
  bytes: Uint8Array,
  objects: ReadonlyMap<string, string>,
): string[] {
  const bruto = new TextDecoder("latin1").decode(bytes);
  const texts: string[] = [];
  for (const bi of bruto.matchAll(/\bBI\b/g)) {
    const dictStart = (bi.index ?? 0) + 2;
    const id = bruto.slice(dictStart).match(/\bID(?=[\s])/);
    if (!id || id.index === undefined) continue;
    const dict = normalizePdfSyntax(
      bruto.slice(dictStart, dictStart + id.index),
    );
    if (dict.includes("EI")) continue;
    const rawFilterField = pdfTopLevelField(
      dict,
      "/(?:F|Filter)(?![A-Za-z0-9])",
      "\\[[^\\]]*\\]|\\/[A-Za-z0-9]+|\\d+\\s+\\d+\\s+R",
    );
    if (!rawFilterField) continue;
    const filters = pdfFiltersOf(rawFilterField, objects);
    if (!filters) continue;
    // ID é seguido de um único byte de espaço antes dos dados.
    const dataStart = dictStart + id.index + 3;
    if (dataStart > bytes.length) continue;
    const parms = pdfDecodeParms(dict, filters.length, objects);
    const rawLength = pdfTopLevelField(
      dict,
      "/(?:DL|Length)(?![A-Za-z0-9])",
      "\\d+(?:\\s+\\d+\\s+R)?",
    );
    const declaredLength = rawLength
      ? resolvePdfReference(rawLength, objects).match(/^\d+$/)?.[0]
      : undefined;
    const ends: number[] =
      declaredLength !== undefined
        ? [dataStart + Number(declaredLength)]
        : [
            ...bruto.slice(dataStart).matchAll(/\sEI(?=[\s/<>{}()[\]%]|$)/g),
          ].map((m) => dataStart + (m.index ?? 0));
    for (const end of ends) {
      if (end < dataStart || end > bytes.length) continue;
      const data = applyPdfFilterChain(
        bytes.subarray(dataStart, end),
        filters,
        parms,
        texts,
      );
      if (data === null || data.length === 0) continue;
      texts.push(...pdfDecodedTexts(data));
      texts.push(...decodePdfInlineImages(data, objects));
      break;
    }
  }
  return texts;
}

function decodePdfStreamsOnce(
  bytes: Uint8Array,
  objects: ReadonlyMap<string, string>,
): { texts: string[]; streams: PdfDecodedStream[] } {
  const bruto = new TextDecoder("latin1").decode(bytes);
  const texts: string[] = [];
  const streams: PdfDecodedStream[] = [];
  const streamKeyword = /\bstream(?:\r\n|\n|\r)/g;
  for (const match of bruto.matchAll(streamKeyword)) {
    const start = (match.index ?? 0) + match[0].length;
    // Dicionário do objeto: do `n g obj` até o stream. Cortar
    // no último "obj" solto era isca: `/Title (obj)` depois do
    // /Filter truncava o dicionário e o stream passava limpo.
    // Candidato que declara /Filter é tentado (união das
    // leituras, como no conflito solto×comprimido): isca
    // `(9 9 obj)` em string não esconde o dicionário real.
    const objStarts = [
      ...bruto.slice(0, match.index).matchAll(/\d+\s+\d+\s+obj\b/g),
    ].map((m) => m.index ?? 0);
    const candidates = (objStarts.length > 0 ? objStarts.slice(-4) : [0])
      .map((from) => normalizePdfSyntax(bruto.slice(from, match.index)))
      .filter(
        (dict, index, all) =>
          all.indexOf(dict) === index &&
          pdfTopLevelField(
            dict,
            "/Filter(?![A-Za-z0-9])",
            "\\[[^\\]]*\\]|\\/[A-Za-z0-9]+|\\d+\\s+\\d+\\s+R",
          ) !== undefined,
      );
    for (const dict of candidates) {
      const rawFilterField = pdfTopLevelField(
        dict,
        "/Filter(?![A-Za-z0-9])",
        "\\[[^\\]]*\\]|\\/[A-Za-z0-9]+|\\d+\\s+\\d+\\s+R",
      );
      if (!rawFilterField) continue;
      const filters = pdfFiltersOf(rawFilterField, objects);
      if (!filters) continue;
      // /Length direto ou indireto recorta exato (binário pode
      // conter "endstream"); ausente cai na busca do marcador.
      const rawLength = pdfTopLevelField(
        dict,
        "/Length(?![A-Za-z0-9])",
        "\\d+(?:\\s+\\d+\\s+R)?",
      );
      const declaredLength = rawLength
        ? resolvePdfReference(rawLength, objects).match(/^\d+$/)?.[0]
        : undefined;
      let end = bruto.indexOf("endstream", start);
      if (declaredLength !== undefined) {
        const exactEnd = start + Number(declaredLength);
        if (exactEnd <= bytes.length) end = exactEnd;
      }
      if (end < start) continue;
      let raw = bytes.subarray(start, end);
      // Sem /Length exato, o EOL antes de endstream não é dado.
      if (declaredLength === undefined) {
        let trimmed = raw.length;
        while (
          trimmed > 0 &&
          (raw[trimmed - 1] === 0x0a || raw[trimmed - 1] === 0x0d)
        )
          trimmed--;
        raw = raw.subarray(0, trimmed);
      }
      const data = applyPdfFilterChain(
        raw,
        filters,
        pdfDecodeParms(dict, filters.length, objects),
        texts,
      );
      if (data === null || data.length === 0) continue;
      const text = new TextDecoder("latin1").decode(data);
      streams.push({ dict, text, data });
      texts.push(...pdfDecodedTexts(data));
      // Imagem inline dentro do content stream decodificado.
      texts.push(...decodePdfInlineImages(data, objects));
    }
  }
  return { texts, streams };
}

/**
 * Objetos comprimidos num object stream (`/Type /ObjStm`): o
 * corpo decodificado abre com pares `número offset` (/N pares,
 * /First = onde os corpos começam) e cada objeto vive sem
 * `obj`/`endobj`, sempre geração 0. Produtor real (qpdf,
 * Ghostscript) guarda /Filter, /DecodeParms e /Length aí
 * dentro — sem extrair, a referência não resolve e o stream
 * de conteúdo passa limpo sem decodificar.
 */
function pdfObjectStreamObjects(
  streams: readonly PdfDecodedStream[],
  objects: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const extracted = new Map<string, string>();
  const numberField = (dict: string, name: string): number | null => {
    const raw = pdfTopLevelField(
      dict,
      `/${name}(?![A-Za-z0-9])`,
      "\\d+(?:\\s+\\d+\\s+R)?",
    );
    if (!raw) return null;
    const resolved = resolvePdfReference(raw, objects);
    return /^\d+$/.test(resolved.trim()) ? Number(resolved) : null;
  };
  for (const { dict, text } of streams) {
    const typeField = pdfTopLevelField(
      dict,
      "/Type(?![A-Za-z0-9])",
      "\\/[A-Za-z0-9]+|\\d+\\s+\\d+\\s+R",
    );
    const typeName = typeField
      ? resolvePdfReference(typeField, objects).trim()
      : "";
    if (typeName !== "/ObjStm") continue;
    const count = numberField(dict, "N");
    const first = numberField(dict, "First");
    if (count === null || first === null || first > text.length) continue;
    const header = text.slice(0, first);
    const pairs = [...header.matchAll(/(\d+)\s+(\d+)/g)].slice(0, count);
    for (const [index, pair] of pairs.entries()) {
      const start = first + Number(pair[2]);
      const next = pairs[index + 1];
      const end = next ? first + Number(next[2]) : text.length;
      if (start < first || start > end || end > text.length) continue;
      extracted.set(
        `${pair[1]} 0`,
        normalizePdfSyntax(text.slice(start, end)).trim(),
      );
    }
  }
  return extracted;
}

/**
 * Duas passadas: a primeira decodifica com os objetos soltos e
 * extrai os comprimidos do /ObjStm; a segunda resolve
 * /Filter, /DecodeParms e /Length que apontam pra dentro do
 * object stream. Se o mesmo número existe solto e comprimido
 * com corpos diferentes (revisão incremental decide pelo
 * xref, que a varredura não lê), as duas leituras são
 * varridas — segredo não escapa pela ambiguidade.
 */
function decodePdfStreams(bytes: Uint8Array): string[] {
  const bruto = new TextDecoder("latin1").decode(bytes);
  const plain = pdfIndirectObjects(bruto);
  const firstPass = decodePdfStreamsOnce(bytes, plain);
  const compressed = pdfObjectStreamObjects(firstPass.streams, plain);
  if (compressed.size === 0) return firstPass.texts;
  const texts = new Set(firstPass.texts);
  const merged = new Map(plain);
  let conflict = false;
  for (const [key, body] of compressed) {
    const existing = merged.get(key);
    if (existing === undefined) merged.set(key, body);
    else if (existing !== body) conflict = true;
  }
  for (const text of decodePdfStreamsOnce(bytes, merged).texts) texts.add(text);
  if (conflict) {
    const compressedWins = new Map(plain);
    for (const [key, body] of compressed) compressedWins.set(key, body);
    for (const text of decodePdfStreamsOnce(bytes, compressedWins).texts)
      texts.add(text);
  }
  return [...texts];
}

export function decodePdfText(bytes: Uint8Array): string[] {
  const bruto = new TextDecoder("latin1").decode(bytes);
  return [
    ...pdfStringsOf(bruto),
    ...decodePdfStreams(bytes),
    // Imagem inline em content stream não comprimido.
    ...decodePdfInlineImages(bytes, pdfIndirectObjects(bruto)),
  ];
}

/** Metadados textuais do JPG: segmentos APPn e COM (EXIF/XMP/IPTC). */
export function decodeJpegMetadata(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return texts;
  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    const marcador = bytes[pos + 1] ?? 0;
    if (marcador === 0xda || marcador === 0xd9) break; // SOS/EOI: resto é pixel
    const size = ((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0);
    if (size < 2 || pos + 2 + size > bytes.length) break;
    const segmento = bytes.subarray(pos + 4, pos + 2 + size);
    if ((marcador >= 0xe0 && marcador <= 0xef) || marcador === 0xfe) {
      texts.push(new TextDecoder("latin1").decode(segmento));
      // EXIF/XP* e comentários podem vir em UTF-16LE/BE.
      for (const label of ["utf-16le", "utf-16be"] as const) {
        try {
          texts.push(new TextDecoder(label).decode(segmento));
        } catch {
          // rótulo não suportado: o latin1 já cobre o ASCII.
        }
      }
    }
    pos += 2 + size;
  }
  return texts;
}

/**
 * Chunks de texto do PNG (screenshot e paleta emitidos): tEXt em
 * latin1, zTXt comprimido, iTXt em UTF-8 (comprimido ou não) e
 * eXIf. Sem decodificar, segredo em zTXt/iTXt comprimido não
 * existe nos bytes crus e a varredura chamava o PNG de limpo.
 * Chunk truncado ou que não infla é ignorado aqui — os bytes crus
 * dele continuam varridos pela via raw.
 */
export function decodePngText(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 8 || signature.some((b, i) => bytes[i] !== b))
    return texts;
  const u32 = (i: number): number =>
    (((bytes[i] ?? 0) << 24) |
      ((bytes[i + 1] ?? 0) << 16) |
      ((bytes[i + 2] ?? 0) << 8) |
      (bytes[i + 3] ?? 0)) >>>
    0;
  const latin1 = (data: Uint8Array): string =>
    new TextDecoder("latin1").decode(data);
  const inflated = (data: Uint8Array): Uint8Array | null => {
    try {
      // Teto contra zip bomb em metadado: texto de chunk legítimo
      // é pequeno; acima disso o chunk não é decodificado.
      return inflateSync(data, { maxOutputLength: 8 * 1024 * 1024 });
    } catch {
      return null;
    }
  };
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const size = u32(pos);
    if (pos + 12 + size > bytes.length) break;
    const kind = latin1(bytes.subarray(pos + 4, pos + 8));
    const data = bytes.subarray(pos + 8, pos + 8 + size);
    pos += 12 + size;
    if (kind === "IEND") break;
    if (kind === "eXIf") {
      texts.push(latin1(data));
      for (const label of ["utf-16le", "utf-16be"] as const) {
        try {
          texts.push(new TextDecoder(label).decode(data));
        } catch {
          // rótulo não suportado: o latin1 já cobre o ASCII.
        }
      }
      continue;
    }
    if (kind !== "tEXt" && kind !== "zTXt" && kind !== "iTXt") continue;
    const keywordEnd = data.indexOf(0);
    if (keywordEnd < 0) continue;
    const keyword = latin1(data.subarray(0, keywordEnd));
    if (kind === "tEXt") {
      texts.push(`${keyword}: ${latin1(data.subarray(keywordEnd + 1))}`);
    } else if (kind === "zTXt") {
      // keyword\0 + método de compressão (0 = deflate) + texto inflado.
      if (data[keywordEnd + 1] !== 0) continue;
      const plain = inflated(data.subarray(keywordEnd + 2));
      if (plain) texts.push(`${keyword}: ${latin1(plain)}`);
    } else {
      // iTXt: keyword\0 + flag/método de compressão + idioma\0 +
      // keyword traduzida\0 + texto UTF-8.
      const compressionFlag = data[keywordEnd + 1];
      if (compressionFlag !== 0 && compressionFlag !== 1) continue;
      if (data[keywordEnd + 2] !== 0) continue;
      let cursor = keywordEnd + 3;
      for (let fields = 0; fields < 2; fields++) {
        const end = data.indexOf(0, cursor);
        if (end < 0) {
          cursor = -1;
          break;
        }
        cursor = end + 1;
      }
      if (cursor < 0) continue;
      const raw = data.subarray(cursor);
      const plain = compressionFlag === 1 ? inflated(raw) : raw;
      if (plain)
        texts.push(`${keyword}: ${new TextDecoder("utf-8").decode(plain)}`);
    }
  }
  return texts;
}

/**
 * Texto das extensões do GIF: comentário (0xFE), texto puro (0x01)
 * e aplicação (0xFF, onde mora o XMP). O conteúdo vem em
 * sub-blocos de até 255 bytes com tamanho prefixado — segredo
 * partido entre dois sub-blocos não existe contíguo nos bytes
 * crus e a varredura raw chamava o GIF de limpo. Aqui os
 * sub-blocos são remontados. Bloco truncado encerra a leitura;
 * os bytes crus dele continuam varridos pela via raw.
 */
export function decodeGifText(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 6));
  if (header !== "GIF87a" && header !== "GIF89a") return texts;
  if (bytes.length < 13) return texts;
  // Logical Screen Descriptor: packed field diz se há tabela global.
  const packed = bytes[10] ?? 0;
  let pos = 13;
  if (packed & 0x80) pos += 3 * 2 ** ((packed & 0x07) + 1);
  const subBlocks = (inicio: number): { data: Uint8Array; fim: number } => {
    const parts: Uint8Array[] = [];
    let cursor = inicio;
    while (cursor < bytes.length) {
      const size = bytes[cursor] ?? 0;
      cursor++;
      if (size === 0) break;
      parts.push(bytes.subarray(cursor, cursor + size));
      cursor += size;
    }
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const data = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      data.set(part, offset);
      offset += part.length;
    }
    return { data, fim: cursor };
  };
  while (pos < bytes.length) {
    const introducer = bytes[pos] ?? 0;
    if (introducer === 0x3b) break; // trailer
    if (introducer === 0x21) {
      const label = bytes[pos + 1] ?? 0;
      if (label === 0xfe || label === 0x01 || label === 0xff) {
        // Texto puro abre com bloco fixo de 12 bytes (grade/fonte) e
        // aplicação com 11 (identificador + autenticação); o texto
        // vem nos sub-blocos seguintes.
        const fixed = label === 0x01 ? 12 : label === 0xff ? 11 : 0;
        let inicio = pos + 2;
        if (fixed > 0) {
          if ((bytes[inicio] ?? 0) !== fixed) break;
          inicio += 1 + fixed;
        }
        const { data, fim } = subBlocks(inicio);
        texts.push(new TextDecoder("latin1").decode(data));
        pos = fim;
      } else {
        // Graphic Control (0xF9) e demais: sub-blocos sem texto.
        pos = subBlocks(pos + 2).fim;
      }
    } else if (introducer === 0x2c) {
      // Image Descriptor + tabela local opcional + dados LZW em
      // sub-blocos: pixel, não texto — só pula.
      if (pos + 10 > bytes.length) break;
      const imagePacked = bytes[pos + 9] ?? 0;
      let inicio = pos + 10;
      if (imagePacked & 0x80) inicio += 3 * 2 ** ((imagePacked & 0x07) + 1);
      pos = subBlocks(inicio + 1).fim; // +1: tamanho mínimo do código LZW
    } else break; // bloco desconhecido: não adivinha o resto
  }
  return texts;
}

/**
 * Metadados do WebP (contêiner RIFF): chunks `EXIF` e `XMP `.
 * EXIF pode vir em UTF-16LE/BE (XP*), onde o segredo não existe
 * em ASCII nos bytes crus. Chunk truncado encerra a leitura; os
 * bytes crus dele continuam varridos pela via raw.
 */
export function decodeWebpText(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  const latin1 = (data: Uint8Array): string =>
    new TextDecoder("latin1").decode(data);
  if (
    bytes.length < 12 ||
    latin1(bytes.subarray(0, 4)) !== "RIFF" ||
    latin1(bytes.subarray(8, 12)) !== "WEBP"
  )
    return texts;
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const kind = latin1(bytes.subarray(pos, pos + 4));
    const size =
      ((bytes[pos + 4] ?? 0) |
        ((bytes[pos + 5] ?? 0) << 8) |
        ((bytes[pos + 6] ?? 0) << 16) |
        ((bytes[pos + 7] ?? 0) << 24)) >>>
      0;
    if (pos + 8 + size > bytes.length) break;
    const data = bytes.subarray(pos + 8, pos + 8 + size);
    pos += 8 + size + (size % 2); // chunk ímpar tem byte de padding
    if (kind !== "EXIF" && kind !== "XMP ") continue;
    texts.push(latin1(data));
    for (const label of ["utf-16le", "utf-16be"] as const) {
      try {
        texts.push(new TextDecoder(label).decode(data));
      } catch {
        // rótulo não suportado: o latin1 já cobre o ASCII.
      }
    }
  }
  return texts;
}

function metadataTexts(data: Uint8Array): string[] {
  const texts = [new TextDecoder("latin1").decode(data)];
  // EXIF/XP* pode vir em UTF-16LE/BE: o segredo não existe em
  // ASCII nos bytes crus.
  for (const label of ["utf-16le", "utf-16be"] as const) {
    try {
      texts.push(new TextDecoder(label).decode(data));
    } catch {
      // rótulo não suportado: o latin1 já cobre o ASCII.
    }
  }
  return texts;
}

/**
 * PNG embutido no ICO/CUR: favicon moderno é um PNG inteiro
 * dentro do contêiner (entradas do ICONDIR apontam offset/size),
 * com zTXt/iTXt comprimido e tudo — pela extensão `.ico` a
 * varredura só olhava os bytes crus e chamava de limpo. Entrada
 * BMP/DIB não carrega metadado textual; só o PNG é decodificado.
 * Entrada truncada é ignorada; os crus dela seguem na via raw.
 */
export function decodeIcoText(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  const u16le = (i: number): number =>
    (bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8);
  const u32le = (i: number): number =>
    ((bytes[i] ?? 0) |
      ((bytes[i + 1] ?? 0) << 8) |
      ((bytes[i + 2] ?? 0) << 16) |
      ((bytes[i + 3] ?? 0) << 24)) >>>
    0;
  if (bytes.length < 6 || u16le(0) !== 0) return texts;
  const kind = u16le(2);
  if (kind !== 1 && kind !== 2) return texts; // 1 = ícone, 2 = cursor
  const count = u16le(4);
  for (let i = 0; i < count; i++) {
    const entry = 6 + i * 16;
    if (entry + 16 > bytes.length) break;
    const size = u32le(entry + 8);
    const offset = u32le(entry + 12);
    if (offset + size > bytes.length) continue;
    texts.push(...decodePngText(bytes.subarray(offset, offset + size)));
  }
  return texts;
}

interface IsobmffBox {
  type: string;
  /** Início do payload (depois do cabeçalho size+type[/largesize]). */
  start: number;
  /** Fim exclusivo da caixa. */
  end: number;
}

function isobmffBoxes(
  bytes: Uint8Array,
  inicio: number,
  fim: number,
): IsobmffBox[] {
  const boxes: IsobmffBox[] = [];
  const latin1 = (data: Uint8Array): string =>
    new TextDecoder("latin1").decode(data);
  const u32be = (i: number): number =>
    (((bytes[i] ?? 0) << 24) |
      ((bytes[i + 1] ?? 0) << 16) |
      ((bytes[i + 2] ?? 0) << 8) |
      (bytes[i + 3] ?? 0)) >>>
    0;
  let pos = inicio;
  while (pos + 8 <= fim) {
    let size = u32be(pos);
    const type = latin1(bytes.subarray(pos + 4, pos + 8));
    let header = 8;
    if (size === 1) {
      // largesize de 64 bits: só o baixo importa aqui, com teto.
      if (pos + 16 > fim || u32be(pos + 8) !== 0) break;
      size = u32be(pos + 12);
      header = 16;
    } else if (size === 0) size = fim - pos; // caixa até o fim do pai
    if (size < header || pos + size > fim) break;
    boxes.push({ type, start: pos + header, end: pos + size });
    pos += size;
  }
  return boxes;
}

/**
 * Metadados do AVIF/HEIC (ISOBMFF): Exif e XMP são itens do
 * `meta` — o tipo mora no `iinf`/`infe`, os bytes moram onde o
 * `iloc` aponta (geralmente no `mdat`, junto do bitstream da
 * imagem). EXIF em UTF-16 não existe em ASCII nos crus e XMP é
 * item separado: sem seguir infe+iloc a varredura chamava o
 * arquivo de limpo. Também cobre caixa `Exif`/`XMP_`/`xml `
 * direta e `uuid` de XMP. Caixa truncada encerra a leitura; os
 * bytes crus dela continuam varridos pela via raw.
 */
export function decodeAvifText(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  const latin1 = (data: Uint8Array): string =>
    new TextDecoder("latin1").decode(data);
  const u16be = (i: number): number =>
    ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
  const u32be = (i: number): number =>
    (((bytes[i] ?? 0) << 24) |
      ((bytes[i + 1] ?? 0) << 16) |
      ((bytes[i + 2] ?? 0) << 8) |
      (bytes[i + 3] ?? 0)) >>>
    0;
  const top = isobmffBoxes(bytes, 0, bytes.length);
  const ftyp = top.find((box) => box.type === "ftyp");
  if (!ftyp) return texts;
  const brands = latin1(bytes.subarray(ftyp.start, ftyp.end));
  if (!/(?:avif|avis|heic|heix|hevc|heim|heis|mif1|mif2|msf1)/.test(brands))
    return texts;
  // XMP em uuid (ISOBMFF): BE7ACFCB-97A9-42E8-9C71-999491E3AFAC.
  const xmpUuid = [
    0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94,
    0x91, 0xe3, 0xaf, 0xac,
  ];
  const direct = (box: IsobmffBox): void => {
    if (box.type === "Exif" || box.type === "XMP_" || box.type === "xml ")
      texts.push(...metadataTexts(bytes.subarray(box.start, box.end)));
    else if (
      box.type === "uuid" &&
      xmpUuid.every((b, i) => bytes[box.start + i] === b)
    )
      texts.push(...metadataTexts(bytes.subarray(box.start + 16, box.end)));
  };
  for (const box of top) direct(box);
  const meta = top.find((box) => box.type === "meta");
  if (!meta) return texts;
  // meta é FullBox: 4 bytes de version/flags antes das filhas.
  const children = isobmffBoxes(bytes, meta.start + 4, meta.end);
  for (const box of children) direct(box);
  // Tipos de item declarados no iinf/infe (versão >= 2 traz o tipo).
  const metadataItems = new Set<number>();
  const iinf = children.find((box) => box.type === "iinf");
  if (iinf) {
    const iinfVersion = bytes[iinf.start] ?? 0;
    const entriesStart = iinf.start + 4 + (iinfVersion === 0 ? 2 : 4);
    for (const infe of isobmffBoxes(bytes, entriesStart, iinf.end)) {
      if (infe.type !== "infe") continue;
      const version = bytes[infe.start] ?? 0;
      if (version < 2) continue;
      const itemId =
        version === 2 ? u16be(infe.start + 4) : u32be(infe.start + 4);
      const typeStart = infe.start + 4 + (version === 2 ? 4 : 6);
      const itemType = latin1(bytes.subarray(typeStart, typeStart + 4));
      if (itemType === "Exif" || itemType === "mime" || itemType === "xml ")
        metadataItems.add(itemId);
    }
  }
  if (metadataItems.size === 0) return texts;
  // iloc: onde os bytes de cada item moram (extents no arquivo).
  const iloc = children.find((box) => box.type === "iloc");
  if (!iloc) return texts;
  const version = bytes[iloc.start] ?? 0;
  let pos = iloc.start + 4;
  const sizes = bytes[pos] ?? 0;
  const offsetSize = sizes >> 4;
  const lengthSize = sizes & 0x0f;
  const baseOffsetSize = (bytes[pos + 1] ?? 0) >> 4;
  const indexSize =
    version === 1 || version === 2 ? (bytes[pos + 1] ?? 0) & 0x0f : 0;
  pos += 2;
  const readInt = (size: number): number => {
    let value = 0;
    for (let i = 0; i < size; i++) value = value * 256 + (bytes[pos + i] ?? 0);
    pos += size;
    return value;
  };
  const itemCount = version < 2 ? u16be(pos) : u32be(pos);
  pos += version < 2 ? 2 : 4;
  for (let item = 0; item < itemCount && pos < iloc.end; item++) {
    const itemId = version < 2 ? u16be(pos) : u32be(pos);
    pos += version < 2 ? 2 : 4;
    if (version === 1 || version === 2) pos += 2; // construction_method
    pos += 2; // data_reference_index
    const baseOffset = readInt(baseOffsetSize);
    const extentCount = u16be(pos);
    pos += 2;
    for (let extent = 0; extent < extentCount && pos < iloc.end; extent++) {
      if (indexSize > 0) readInt(indexSize);
      const offset = baseOffset + readInt(offsetSize);
      const length = readInt(lengthSize);
      if (!metadataItems.has(itemId)) continue;
      if (offset + length > bytes.length) continue;
      texts.push(...metadataTexts(bytes.subarray(offset, offset + length)));
    }
  }
  return texts;
}

/**
 * Registros da tabela `name` de uma fonte OpenType: plataforma
 * Unicode/Windows guarda o texto em UTF-16BE (copyright, descrição,
 * URL do fabricante/licença — onde um token colado não existe em
 * ASCII nos bytes crus) e Macintosh em latin1 aproximado.
 * Registro truncado é ignorado; os crus seguem na via raw.
 */
function decodeNameTable(table: Uint8Array): string[] {
  const texts: string[] = [];
  const u16be = (i: number): number =>
    ((table[i] ?? 0) << 8) | (table[i + 1] ?? 0);
  if (table.length < 6) return texts;
  const count = u16be(2);
  const storage = u16be(4);
  for (let i = 0; i < count; i++) {
    const record = 6 + i * 12;
    if (record + 12 > table.length) break;
    const platform = u16be(record);
    const length = u16be(record + 8);
    const offset = storage + u16be(record + 10);
    if (offset + length > table.length) continue;
    const data = table.subarray(offset, offset + length);
    if (platform === 0 || platform === 3)
      texts.push(new TextDecoder("utf-16be").decode(data));
    else texts.push(new TextDecoder("latin1").decode(data));
  }
  return texts;
}

const WOFF2_KNOWN_TAGS: readonly string[] = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
];

/**
 * Texto escondido em fonte web/desktop (TTF/OTF/TTC/WOFF/WOFF2):
 * tabela `name` em UTF-16BE e, no WOFF/WOFF2, as tabelas inteiras
 * comprimidas (zlib/brotli) — nem o ASCII sobrevive nos bytes
 * crus. Metadado estendido do WOFF/WOFF2 (XML comprimido) idem.
 * Fonte truncada ou que não descomprime é ignorada aqui; os
 * bytes crus dela continuam varridos pela via raw.
 */
export function decodeFontText(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  const latin1 = (data: Uint8Array): string =>
    new TextDecoder("latin1").decode(data);
  const u16be = (i: number): number =>
    ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
  const u32be = (i: number): number =>
    (((bytes[i] ?? 0) << 24) |
      ((bytes[i + 1] ?? 0) << 16) |
      ((bytes[i + 2] ?? 0) << 8) |
      (bytes[i + 3] ?? 0)) >>>
    0;
  const inflated = (data: Uint8Array, brotli: boolean): Uint8Array | null => {
    try {
      const opts = { maxOutputLength: 64 * 1024 * 1024 };
      return brotli
        ? brotliDecompressSync(data, opts)
        : inflateSync(data, opts);
    } catch {
      return null;
    }
  };
  const signature = latin1(bytes.subarray(0, 4));
  // sfnt avulso ou coleção TTC (cada fonte com seu diretório;
  // offsets de tabela são absolutos no arquivo).
  const sfntOffsets: number[] =
    signature === "ttcf"
      ? Array.from({ length: u32be(8) }, (_, i) => u32be(12 + i * 4))
      : [0];
  if (
    signature === "ttcf" ||
    signature === "\x00\x01\x00\x00" ||
    signature === "OTTO" ||
    signature === "true" ||
    signature === "typ1"
  ) {
    for (const base of sfntOffsets) {
      const tables = u16be(base + 4);
      for (let i = 0; i < tables; i++) {
        const entry = base + 12 + i * 16;
        if (entry + 16 > bytes.length) break;
        if (latin1(bytes.subarray(entry, entry + 4)) !== "name") continue;
        const offset = u32be(entry + 8);
        const length = u32be(entry + 12);
        if (offset + length > bytes.length) continue;
        texts.push(...decodeNameTable(bytes.subarray(offset, offset + length)));
      }
    }
    return texts;
  }
  if (signature === "wOFF") {
    const tables = u16be(12);
    for (let i = 0; i < tables; i++) {
      const entry = 44 + i * 20;
      if (entry + 20 > bytes.length) break;
      if (latin1(bytes.subarray(entry, entry + 4)) !== "name") continue;
      const offset = u32be(entry + 4);
      const compressedLength = u32be(entry + 8);
      const originalLength = u32be(entry + 12);
      if (offset + compressedLength > bytes.length) continue;
      const stored = bytes.subarray(offset, offset + compressedLength);
      const table =
        compressedLength < originalLength ? inflated(stored, false) : stored;
      if (table) texts.push(...decodeNameTable(table));
    }
    // Metadado estendido: XML comprimido em zlib.
    const metaOffset = u32be(24);
    const metaLength = u32be(28);
    if (metaOffset > 0 && metaOffset + metaLength <= bytes.length) {
      const meta = inflated(
        bytes.subarray(metaOffset, metaOffset + metaLength),
        false,
      );
      if (meta) texts.push(new TextDecoder("utf-8").decode(meta));
    }
    return texts;
  }
  if (signature === "wOF2") {
    // Diretório de tabelas com comprimentos em base128; o fluxo
    // brotli seguinte concatena as tabelas (transformadas ou não)
    // na ordem do diretório. Só a `name` interessa: ela nunca é
    // transformada, basta somar os comprimentos anteriores.
    const tables = u16be(12);
    let pos = 48;
    const base128 = (): number | null => {
      let value = 0;
      for (let i = 0; i < 5; i++) {
        const byte = bytes[pos++];
        if (byte === undefined) return null;
        value = value * 128 + (byte & 0x7f);
        if ((byte & 0x80) === 0) return value;
      }
      return null;
    };
    let nameRange: { start: number; length: number } | null = null;
    let streamLength = 0;
    for (let i = 0; i < tables; i++) {
      const flags = bytes[pos++];
      if (flags === undefined) return texts;
      const tagIndex = flags & 0x3f;
      const transformVersion = flags >> 6;
      let tag = WOFF2_KNOWN_TAGS[tagIndex] ?? "";
      if (tagIndex === 63) {
        tag = latin1(bytes.subarray(pos, pos + 4));
        pos += 4;
      }
      const originalLength = base128();
      if (originalLength === null) return texts;
      // transformLength só existe fora da transformada nula:
      // glyf/loca nula é a versão 3, nas demais é a 0.
      const nullTransform =
        tag === "glyf" || tag === "loca"
          ? transformVersion === 3
          : transformVersion === 0;
      const storedLength = nullTransform ? originalLength : base128();
      if (storedLength === null) return texts;
      if (tag === "name")
        nameRange = { start: streamLength, length: storedLength };
      streamLength += storedLength;
    }
    const compressedLength = u32be(20);
    if (pos + compressedLength > bytes.length) return texts;
    const stream = inflated(bytes.subarray(pos, pos + compressedLength), true);
    if (
      stream &&
      nameRange &&
      nameRange.start + nameRange.length <= stream.length
    )
      texts.push(
        ...decodeNameTable(
          stream.subarray(nameRange.start, nameRange.start + nameRange.length),
        ),
      );
    // Metadado estendido: XML comprimido em brotli.
    const metaOffset = u32be(28);
    const metaLength = u32be(32);
    if (metaOffset > 0 && metaOffset + metaLength <= bytes.length) {
      const meta = inflated(
        bytes.subarray(metaOffset, metaOffset + metaLength),
        true,
      );
      if (meta) texts.push(new TextDecoder("utf-8").decode(meta));
    }
    return texts;
  }
  return texts;
}

/** Conteúdo do artefato: memória ou disco (lido na hora, um por vez). */
export function artifactContent(artifact: ArtifactInput): string | Uint8Array {
  if (artifact.content !== undefined) return artifact.content;
  if (artifact.filePath === undefined)
    throw new Error(
      `artefato ${artifact.path} sem content nem filePath pra varrer`,
    );
  return /\.(?:json|md|txt|svg|css|js|mjs|html|xml|csv)$/i.test(artifact.path)
    ? readFileSync(artifact.filePath, "utf8")
    : readFileSync(artifact.filePath);
}

/** Textos decodificados que a varredura sabe extrair sozinha. */
export function decodedTextsOf(artifact: ArtifactInput): string[] {
  return decodedTextsOfContent(artifact, artifactContent(artifact));
}

function decodedTextsOfContent(
  artifact: ArtifactInput,
  content: string | Uint8Array,
): string[] {
  const texts = [...(artifact.decodedTexts ?? [])];
  if (typeof content === "string") return texts;
  const name = artifact.path.toLowerCase();
  if (name.endsWith(".aco")) texts.push(...decodeAcoNames(content));
  else if (name.endsWith(".pdf")) texts.push(...decodePdfText(content));
  else if (name.endsWith(".jpg") || name.endsWith(".jpeg"))
    texts.push(...decodeJpegMetadata(content));
  else if (name.endsWith(".png")) texts.push(...decodePngText(content));
  else if (name.endsWith(".gif")) texts.push(...decodeGifText(content));
  else if (name.endsWith(".webp")) texts.push(...decodeWebpText(content));
  else if (name.endsWith(".ico") || name.endsWith(".cur"))
    texts.push(...decodeIcoText(content));
  else if (
    name.endsWith(".avif") ||
    name.endsWith(".heic") ||
    name.endsWith(".heif")
  )
    texts.push(...decodeAvifText(content));
  else if (/\.(?:ttf|otf|ttc|woff2?)$/.test(name))
    texts.push(...decodeFontText(content));
  return texts;
}

/**
 * Redige segredos de um texto qualquer (ex.: texto do nó em
 * contrastFailures, aviso propagado): o relatório aponta o nó sem
 * republicar o valor que a varredura acabou de bloquear.
 */
export function redactSecrets(text: string): string {
  let output = text;
  for (const pattern of PATTERNS) {
    pattern.regex.lastIndex = 0;
    output = output.replace(pattern.regex, (m, ...grupos: unknown[]) => {
      const capturado = typeof grupos[0] === "string" ? grupos[0] : m;
      if (pattern.kind !== "private-key" && isPlaceholder(capturado)) return m;
      if (pattern.kind === "password-in-url")
        return m.replace(capturado, "[redigido]");
      if (pattern.kind === "generic-secret-assignment")
        return m.replace(capturado, "[redigido]");
      if (pattern.kind === "bearer-token") return "Bearer [redigido]";
      return "[redigido]";
    });
  }
  output = output.replace(
    /\b([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH)[A-Z0-9_]*)\s*=\s*(\S+)/g,
    (m, chave: string, value: string) =>
      isPlaceholder(value) ? m : `${chave}=[redigido]`,
  );
  output = output
    .split("\n")
    .map((linha) => {
      const m = linha.match(ENV_KEY);
      return m?.[1] && m[2] && !isPlaceholder(m[2])
        ? `${m[1]}=[redigido]`
        : linha;
    })
    .join("\n");
  return output;
}

interface ScanTextOptions {
  baseLine?: number;
  skipFirstLine?: boolean;
  skipLastLine?: boolean;
}

function scanText(
  artifact: ArtifactInput,
  text: string,
  via: NonNullable<SecurityFinding["via"]>,
  findings: SecurityFinding[],
  options: ScanTextOptions = {},
): void {
  const vistos = new Set(
    findings.map((f) => `${f.kind}|${f.redacted}|${f.path}`),
  );
  const adicionar = (achado: SecurityFinding) => {
    const chave = `${achado.kind}|${achado.redacted}|${achado.path}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    findings.push(achado);
  };
  for (const pattern of PATTERNS) {
    pattern.regex.lastIndex = 0;
    for (const m of text.matchAll(pattern.regex)) {
      const captured = m[1] ?? m[0];
      if (pattern.kind !== "private-key" && isPlaceholder(captured)) continue;
      const linha = (options.baseLine ?? 1) + lineOf(text, m.index ?? 0) - 1;
      adicionar({
        kind: pattern.kind,
        severity: "blocking",
        path: artifact.path,
        line: linha,
        message:
          `${pattern.describe(m)} em ${artifact.path}:${linha}` +
          (via === "decoded"
            ? " (text decodificado do formato)"
            : via === "source"
              ? " (fonte anterior à rasterização)"
              : "") +
          " — remover da fonte e rotacionar o segredo",
        redacted: pattern.describe(m),
        via,
      });
    }
  }
  // Linhas estilo .env (CHAVE_SECRETA=valor) mesmo fora de .env:
  // é assim que env de build vaza pra dentro de bundle/prova.
  // Iteração por índice, sem split: texto de centenas de MB não
  // vira array de milhões de linhas retido.
  let inicio = 0;
  let idx = (options.baseLine ?? 1) - 1;
  while (inicio <= text.length) {
    const fim = text.indexOf("\n", inicio);
    const linha = fim === -1 ? text.slice(inicio) : text.slice(inicio, fim);
    const parcial =
      (options.skipFirstLine && inicio === 0) ||
      (options.skipLastLine && fim === -1);
    if (parcial) {
      if (fim === -1) break;
      inicio = fim + 1;
      idx += 1;
      continue;
    }
    const m = linha.match(ENV_KEY);
    if (m?.[1] && m[2] && !isPlaceholder(m[2])) {
      if (
        !findings.some(
          (f) =>
            f.line === idx + 1 && f.path === artifact.path && f.via === via,
        )
      )
        adicionar({
          kind: "env-leak",
          severity: "blocking",
          path: artifact.path,
          line: idx + 1,
          message: `variável de ambiente secreta ${m[1]} com value em ${artifact.path}:${idx + 1} (value omitido)`,
          redacted: `${m[1]}=<omitido, ${m[2].trim().length} chars>`,
          via,
        });
    }
    if (fim === -1) break;
    inicio = fim + 1;
    idx += 1;
  }
}

/**
 * Varre um artefato nas três vias: bytes crus (latin1, padrão
 * ASCII), texto decodificado do formato e fonte pré-rasterização.
 * O valor nunca volta no achado.
 */
const LARGE_ARTIFACT_BYTES = 8 * 1024 * 1024;
const SCAN_CHUNK_BYTES = 4 * 1024 * 1024;
const SCAN_OVERLAP_BYTES = 256 * 1024;

/**
 * Artefato grande (bundle/reference com dezenas de telas passa de
 * 512 MB): ler inteiro como string estoura o limite de string do
 * Node e a emissao morre. Varre em chunks com overlap maior que
 * qualquer token dos padroes; linha base acompanha o chunk.
 */
function scanLargeFile(
  artifact: ArtifactInput,
  findings: SecurityFinding[],
): void {
  const fd = openSync(artifact.filePath as string, "r");
  try {
    const size = statSync(artifact.filePath as string).size;
    const buffer = Buffer.alloc(SCAN_CHUNK_BYTES);
    let offset = 0;
    let carry = "";
    let baseLine = 1;
    while (offset < size) {
      const read = readSync(fd, buffer, 0, SCAN_CHUNK_BYTES, offset);
      if (read === 0) break;
      const last = offset + read >= size;
      const text = carry + buffer.toString("latin1", 0, read);
      scanText(artifact, text, "raw", findings, {
        baseLine,
        skipFirstLine: offset > 0,
        skipLastLine: !last,
      });
      if (last) break;
      const consumed = text.slice(0, text.length - SCAN_OVERLAP_BYTES);
      baseLine += consumed.split("\n").length - 1;
      carry = text.slice(text.length - SCAN_OVERLAP_BYTES);
      offset += read;
    }
  } finally {
    closeSync(fd);
  }
}

export function scanArtifact(artifact: ArtifactInput): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  if (
    artifact.content === undefined &&
    artifact.filePath !== undefined &&
    statSync(artifact.filePath).size > LARGE_ARTIFACT_BYTES
  ) {
    const base = artifact.path.replace(/\\/g, "/").split("/").pop() ?? "";
    if (
      /^\.env(\..+)?$/.test(base) &&
      !/\.example$|\.sample$|\.template$/.test(base)
    )
      findings.push({
        kind: "env-leak",
        severity: "blocking",
        path: artifact.path,
        line: 1,
        message: `file ${base} dentro dos artifacts emitidos: .env não vai junto do Figma`,
        redacted: ".env vazado (conteúdo omitido)",
        via: "raw",
      });
    scanLargeFile(artifact, findings);
    for (const decodificado of artifact.decodedTexts ?? [])
      scanText(artifact, decodificado, "decoded", findings);
    if (artifact.sourceText)
      scanText(artifact, artifact.sourceText, "source", findings);
    return findings;
  }
  const content = artifactContent(artifact);
  const text =
    typeof content === "string"
      ? content
      : new TextDecoder("latin1").decode(content);
  const base = artifact.path.replace(/\\/g, "/").split("/").pop() ?? "";
  const isEnvFile =
    /^\.env(\..+)?$/.test(base) &&
    !/\.example$|\.sample$|\.template$/.test(base);
  if (isEnvFile) {
    findings.push({
      kind: "env-leak",
      severity: "blocking",
      path: artifact.path,
      line: 1,
      message: `file ${base} dentro dos artifacts emitidos: .env não vai junto do Figma`,
      redacted: ".env vazado (conteúdo omitido)",
      via: "raw",
    });
  }
  scanText(artifact, text, "raw", findings);
  for (const decodificado of decodedTextsOfContent(artifact, content))
    scanText(artifact, decodificado, "decoded", findings);
  if (artifact.sourceText)
    scanText(artifact, artifact.sourceText, "source", findings);
  return findings;
}

const UNKNOWN_ORIGIN =
  /^(unknown|desconhecid[ao]|none|n\/a|sem origin|sem licen[çc]a|-|\?+)$/i;

function knownValue(v: string | undefined): boolean {
  return (
    typeof v === "string" && v.trim() !== "" && !UNKNOWN_ORIGIN.test(v.trim())
  );
}

const GENERIC_FONTS =
  /^(sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|-apple-system|blinkmacsystemfont|segoe ui|helvetica( neue)?|arial|times( new roman)?|courier( new)?|georgia|verdana|tahoma|trebuchet ms|apple color emoji|segoe ui emoji|noto color emoji)$/i;

/**
 * Classifica o asset pela evidência disponível — nunca inventa
 * origem a partir do formato da URL:
 * - declared: origem/licença/fonte declareds (config sites[].assets[]
 *   ou quem chama); é a palavra do dono do projeto, registrada.
 * - project-file/generated/embedded/system: evidência observada na
 *   coleta (arquivo dentro do projeto/output servido, canvas/screenshot
 *   renderizado, data: embutido no fonte do projeto, fonte genérica
 *   de sistema só referenciada pelo nome).
 * - remote: URL http(s) sem declaração — o host é evidência de onde
 *   baixou, não de licença; bloqueia.
 * - unknown: sem evidência nem declaração; bloqueia (embutido) ou
 *   avisa (só referência, embedded: false).
 */
export function classifyAsset(asset: AssetInput): ClassifiedAsset {
  const src = asset.src ?? asset.path ?? "";
  const declared = [asset.origin, asset.license, asset.source].some(knownValue);
  const licenseKnown = knownValue(asset.license);
  let classification = asset.classification;
  let evidence = asset.evidence ?? "";
  if (!classification) {
    if (declared) {
      classification = "declared";
      evidence ||= `declared: ${[asset.origin, asset.license, asset.source].filter(knownValue).join(" · ")}`;
    } else if (/^(canvas|chart):/i.test(src)) {
      classification = "generated";
      evidence ||=
        "renderizado na captureMode a partir do SVG/canvas da própria página";
    } else if (/^data:/i.test(src)) {
      classification = "embedded";
      evidence ||= "data: embutido no código/artefato do project";
    } else if (/^https?:\/\//i.test(src)) {
      classification = "remote";
      evidence ||= `baixado de ${src.split("/").slice(0, 3).join("/")} sem declaração de licença`;
    } else if (
      asset.kind === "fonte" &&
      GENERIC_FONTS.test((asset.name ?? src).trim())
    ) {
      classification = "system";
      evidence ||= "fonte genérica/de sistema, só referenciada pelo name";
    } else if (asset.kind === "fonte") {
      classification = "font-reference";
      evidence ||=
        "família referenciada pelo name; file da fonte não é embutido na emissão";
    } else {
      classification = "unknown";
      evidence ||= "sem evidência de procedência na coleta e sem declaração";
    }
  }
  const originKnown =
    declared ||
    classification === "project-file" ||
    classification === "generated" ||
    classification === "embedded" ||
    classification === "system";
  return {
    ...asset,
    classification,
    originKnown,
    licenseKnown,
    evidence: evidence || "sem evidência registrada",
  };
}

export function classifyAssets(assets: AssetInput[]): ClassifiedAsset[] {
  return assets.map(classifyAsset);
}

/**
 * Licença/procedência de asset (issue #4 §8): asset sem origem
 * conhecida por evidência ou declaração bloqueia redistribuição —
 * imagem/SVG/fonte/background que entrou no build sem procedência
 * não vai pro Figma/cliente como se fosse do projeto. Remoto sem
 * declaração bloqueia (baixar não é ter licença); referência de
 * fonte sem arquivo embutido avisa. `redistributable: false`
 * bloqueia mesmo com origem conhecida. Rebaixar só de forma
 * declared (`unknownAsset`), nunca em silêncio.
 */
export function checkAssetLicenses(
  assets: AssetInput[],
  opts: SecurityOptions = {},
): SecurityFinding[] {
  const mode = opts.unknownAsset ?? "blocking";
  const findings: SecurityFinding[] = [];
  for (const bruto of assets) {
    const asset = classifyAsset(bruto);
    const label =
      asset.path ?? asset.src ?? asset.name ?? asset.id ?? "(sem name)";
    if (asset.redistributable === false) {
      findings.push({
        kind: "asset-license",
        severity: "blocking",
        path: label,
        line: null,
        message: `asset com redistribuição proibida pela licença declared: ${label} — não emitir/redistribuir`,
        redacted: "redistribuição proibida",
      });
      continue;
    }
    if (asset.originKnown || asset.licenseKnown) continue;
    if (mode === "ignore") continue;
    const soReferencia =
      asset.embedded === false || asset.classification === "font-reference";
    findings.push({
      kind: "asset-license",
      severity: soReferencia && mode === "blocking" ? "warning" : mode,
      path: label,
      line: null,
      message:
        `asset sem origin/licença conhecida (${asset.classification}: ${asset.evidence}): ${label}` +
        (asset.classification === "remote"
          ? " (remoto: baixar não é ter licença)"
          : "") +
        " — declarar em sites[].assets[] no briefingjs.json antes de emitir/redistribuir pro Figma",
      redacted: `origin desconhecida (${asset.classification})`,
    });
  }
  return findings;
}

export interface RedistributionGate {
  /** Só true sem nenhum achado bloqueante de licença. */
  allowed: boolean;
  findings: SecurityFinding[];
  blockedAssets: string[];
}

/** Gate de redistribuição: o que pode sair da máquina junto do Figma. */
export function redistributionGate(
  assets: AssetInput[],
  opts: SecurityOptions = {},
): RedistributionGate {
  const findings = checkAssetLicenses(assets, opts);
  const blockedAssets = findings
    .filter((f) => f.severity === "blocking")
    .map((f) => f.path);
  return { allowed: blockedAssets.length === 0, findings, blockedAssets };
}

/**
 * Varredura completa: artifacts + assets. ok = nenhum bloqueante.
 * Binário também é varrido (cru + decodificado): quem chama não
 * pode filtrar .fig/.pdf/.aco/.jpg pra fora e chamar isso de
 * varredura. scannedPaths registra o conjunto exato.
 */
export function scanArtifacts(
  artifacts: ArtifactInput[],
  assets: AssetInput[] = [],
  opts: SecurityOptions = {},
): SecurityReport {
  const allow = new Set(opts.allowPaths ?? []);
  const scanned = artifacts.filter((a) => !allow.has(a.path));
  const findings = [
    ...scanned.flatMap(scanArtifact),
    ...checkAssetLicenses(assets, opts),
  ];
  const blocking = findings.filter((f) => f.severity === "blocking").length;
  return {
    ok: blocking === 0,
    findings,
    scannedFiles: scanned.length,
    scannedBytes: scanned.reduce(
      (total, a) =>
        total +
        (a.filePath !== undefined && a.content === undefined
          ? statSync(a.filePath).size
          : typeof a.content === "string"
            ? Buffer.byteLength(a.content)
            : (a.content?.length ?? 0)),
      0,
    ),
    scannedPaths: [...new Set(scanned.map((a) => a.path))].sort(),
    assets: classifyAssets(assets),
    blocking,
    warnings: findings.length - blocking,
    redistributionBlocked: blocking > 0,
  };
}

/**
 * O conjunto varrido tem que ser o conjunto emitido — manifesto,
 * bundle, gabarito e compare-report inclusos. Faltou arquivo na
 * varredura, é erro de emissão, não detalhe: lança nomeando o que
 * ficou fora (e o que foi varrido sem ser emitido).
 */
export function assertScannedPaths(
  report: SecurityReport,
  expectedPaths: string[],
): void {
  const expected = [...new Set(expectedPaths)].sort();
  const varrido = report.scannedPaths;
  const faltando = expected.filter((p) => !varrido.includes(p));
  const sobrando = varrido.filter((p) => !expected.includes(p));
  if (faltando.length || sobrando.length)
    throw new Error(
      "varredura de segurança não cobriu o conjunto emitido" +
        (faltando.length ? `; fora da varredura: ${faltando.join(", ")}` : "") +
        (sobrando.length ? `; varrido sem emitir: ${sobrando.join(", ")}` : ""),
    );
}
