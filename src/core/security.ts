// Segurança dos artefatos emitidos: o .fig/bundle/prova/relatório
// vão pra mão de designer, cliente e repositório — segredo que
// vazou do build (env, token em CSS/JS capturado, URL com senha)
// não pode ir junto. Achado nunca expõe o valor: só tipo, arquivo,
// linha e tamanho. Asset sem origem conhecida é achado de licença
// bloqueante configurável: imagem/SVG/fonte sem procedência não
// entra no Figma como se fosse do projeto.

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
}

export interface ArtifactInput {
  path: string;
  content: string | Uint8Array;
}

export interface AssetInput {
  id?: string;
  path?: string;
  src?: string;
  name?: string;
  origin?: string;
  license?: string;
  source?: string;
  /** Licença conhecida mas que proíbe redistribuir (ex.: uso interno). */
  redistributable?: boolean;
}

export interface SecurityOptions {
  /** Asset sem origem/licença conhecida: bloqueia (padrão), avisa ou ignora. */
  unknownAsset?: "blocking" | "warning" | "ignore";
  /** Caminhos isentos (ex.: fixture de teste declarada). */
  allowPaths?: string[];
}

export interface SecurityReport {
  ok: boolean;
  findings: SecurityFinding[];
  scannedFiles: number;
  scannedBytes: number;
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
    describe: (m) => `chave AWS (${m[0].length} chars, valor omitido)`,
  },
  {
    kind: "github-token",
    regex: /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    describe: (m) => `token GitHub (${m[0].length} chars, valor omitido)`,
  },
  {
    kind: "private-key",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g,
    describe: () => "bloco de chave privada PEM (valor omitido)",
  },
  {
    kind: "bearer-token",
    regex: /\bBearer\s+([A-Za-z0-9._~+/=-]{16,})/g,
    describe: (m) => `Bearer token (${(m[1] ?? "").length} chars, valor omitido)`,
  },
  {
    kind: "password-in-url",
    regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:([^\s/@]{3,})@/gi,
    describe: (m) => `senha embutida em URL (${(m[1] ?? "").length} chars, valor omitido)`,
  },
  {
    kind: "generic-secret-assignment",
    regex:
      /\b(?:api[_-]?key|apikey|secret|token|password|passwd|senha|client[_-]?secret|access[_-]?key)\b\s*[:=]\s*["']([^"'\s]{8,})["']/gi,
    describe: (m) => `atribuição de segredo (${(m[1] ?? "").length} chars, valor omitido)`,
  },
  {
    kind: "jwt",
    regex: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    describe: (m) => `JWT (${m[0].length} chars, valor omitido)`,
  },
  {
    kind: "stripe-key",
    regex: /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
    describe: (m) => `chave Stripe (${m[0].length} chars, valor omitido)`,
  },
  {
    kind: "slack-token",
    regex: /xox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    describe: (m) => `token Slack (${m[0].length} chars, valor omitido)`,
  },
  {
    kind: "google-api-key",
    regex: /AIza[A-Za-z0-9_-]{35}\b/g,
    describe: (m) => `chave de API Google (${m[0].length} chars, valor omitido)`,
  },
  {
    kind: "npm-token",
    regex: /npm_[A-Za-z0-9]{36}\b/g,
    describe: (m) => `token npm (${m[0].length} chars, valor omitido)`,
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

/** Varre um artefato. Binário é decodificado como latin1 só pra
 * achar padrão ASCII — o valor nunca volta no achado. */
export function scanArtifact(artifact: ArtifactInput): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const text =
    typeof artifact.content === "string"
      ? artifact.content
      : new TextDecoder("latin1").decode(artifact.content);
  const base = artifact.path.replace(/\\/g, "/").split("/").pop() ?? "";
  const isEnvFile = /^\.env(\..+)?$/.test(base) && !/\.example$|\.sample$|\.template$/.test(base);

  if (isEnvFile) {
    findings.push({
      kind: "env-leak",
      severity: "blocking",
      path: artifact.path,
      line: 1,
      message: `arquivo ${base} dentro dos artefatos emitidos: .env não vai junto do Figma`,
      redacted: ".env vazado (conteúdo omitido)",
    });
  }

  for (const pattern of PATTERNS) {
    pattern.regex.lastIndex = 0;
    for (const m of text.matchAll(pattern.regex)) {
      const captured = m[1] ?? m[0];
      if (pattern.kind !== "private-key" && isPlaceholder(captured)) continue;
      findings.push({
        kind: pattern.kind,
        severity: "blocking",
        path: artifact.path,
        line: lineOf(text, m.index ?? 0),
        message: `${pattern.describe(m)} em ${artifact.path}:${lineOf(text, m.index ?? 0)} — remover da fonte e rotacionar o segredo`,
        redacted: pattern.describe(m),
      });
    }
  }

  // Linhas estilo .env (CHAVE_SECRETA=valor) mesmo fora de .env:
  // é assim que env de build vaza pra dentro de bundle/prova.
  const lines = text.split("\n");
  lines.forEach((linha, idx) => {
    const m = linha.match(ENV_KEY);
    if (!m?.[1] || !m[2] || isPlaceholder(m[2])) return;
    if (findings.some((f) => f.line === idx + 1 && f.path === artifact.path)) return;
    findings.push({
      kind: "env-leak",
      severity: "blocking",
      path: artifact.path,
      line: idx + 1,
      message: `variável de ambiente secreta ${m[1]} com valor em ${artifact.path}:${idx + 1} (valor omitido)`,
      redacted: `${m[1]}=<omitido, ${m[2].trim().length} chars>`,
    });
  });

  return findings;
}

const UNKNOWN_ORIGIN =
  /^(unknown|desconhecid[ao]|none|n\/a|sem origem|sem licen[çc]a|-|\?+)$/i;

function knownValue(v: string | undefined): boolean {
  return typeof v === "string" && v.trim() !== "" && !UNKNOWN_ORIGIN.test(v.trim());
}

/**
 * Licença/procedência de asset (issue #4 §8): asset sem origem
 * conhecida bloqueia redistribuição — imagem/SVG/fonte que entrou no
 * build sem procedência não vai pro Figma/cliente como se fosse do
 * projeto. Origem conhecida mas `redistributable: false` também
 * bloqueia. Configurável só pra rebaixar a aviso/ignorar de forma
 * declarada (`unknownAsset`), nunca em silêncio.
 */
export function checkAssetLicenses(
  assets: AssetInput[],
  opts: SecurityOptions = {},
): SecurityFinding[] {
  const mode = opts.unknownAsset ?? "blocking";
  const findings: SecurityFinding[] = [];
  for (const asset of assets) {
    const label = asset.path ?? asset.src ?? asset.name ?? asset.id ?? "(sem nome)";
    if (asset.redistributable === false) {
      findings.push({
        kind: "asset-license",
        severity: "blocking",
        path: label,
        line: null,
        message: `asset com redistribuição proibida pela licença declarada: ${label} — não emitir/redistribuir`,
        redacted: "redistribuição proibida",
      });
      continue;
    }
    if (mode === "ignore") continue;
    const known = [asset.origin, asset.license, asset.source].some(knownValue);
    if (known) continue;
    const remote = typeof asset.src === "string" && /^https?:\/\//i.test(asset.src);
    findings.push({
      kind: "asset-license",
      severity: mode,
      path: label,
      line: null,
      message:
        `asset sem origem/licença conhecida: ${label}` +
        (remote ? " (remoto: baixar não é ter licença)" : "") +
        " — declarar procedência antes de emitir/redistribuir pro Figma",
      redacted: "origem desconhecida",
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
 * Varredura completa: artefatos + assets. ok = nenhum bloqueante.
 * Binário (.fig/.pdf) também é varrido (latin1, padrão ASCII): quem
 * chama não pode filtrar binário pra fora e chamar isso de varredura.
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
        total + (typeof a.content === "string" ? a.content.length : a.content.length),
      0,
    ),
    blocking,
    warnings: findings.length - blocking,
    redistributionBlocked: blocking > 0,
  };
}
