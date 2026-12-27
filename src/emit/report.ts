// Relatório de análise do produto capturado, a "Visão geral":
// banner social, layout, tipografia, paleta por teoria das cores,
// cores, ícones, espaçamento, movimento, contraste WCAG, peso da
// página e infos de CSS. Tudo medido da captura real; o que a
// captura não mediu, o relatório diz que não mediu.

import {
  type CapturedColor,
  collectPalette,
  parseColor,
} from "../core/colors.js";
import type { CaptureBundle, CaptureNode, Screen } from "../core/model.js";
import { textPdf } from "./pdf.js";

// Raiz da maior tela: é nela que as estatísticas são medidas.
function largestRoot(bundle: CaptureBundle): CaptureNode | undefined {
  let largest: Screen | undefined;
  for (const screen of bundle.screens)
    if (!largest || screen.size.width > largest.size.width)
      largest = screen;
  return largest?.root;
}

function walk(node: CaptureNode, visit: (node: CaptureNode) => void): void {
  const stack = [node];
  while (stack.length) {
    const current = stack.pop() as CaptureNode;
    visit(current);
    // Filhos empilhados ao contrário para visitar em ordem do documento.
    for (let index = current.children.length - 1; index >= 0; index -= 1) {
      const child = current.children[index];
      if (child) stack.push(child);
    }
  }
}

// Monaco/xterm têm design system próprio: fora das estatísticas de
// tipografia e espaçamento do produto.
function walkProduct(
  node: CaptureNode,
  visit: (node: CaptureNode) => void,
): void {
  if (node.id === "monaco" || node.id === "xterm") return;
  visit(node);
  for (const child of node.children) walkProduct(child, visit);
}

// Valores com count, do mais frequente para o menos.
function frequencies(values: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function formatFrequencies(
  values: string[],
  limit?: number,
  suffix = "×",
): string {
  return frequencies(values)
    .slice(0, limit)
    .map(([value, count]) => `${value} (${count}${suffix})`)
    .join(", ");
}

// "16px" -> 16; qualquer outra unidade volta null.
function pxValue(value: string | undefined): number | null {
  const match = value?.match(/^(-?[\d.]+)px$/);
  return match ? Number(match[1]) : null;
}

function hslOf(color: CapturedColor): { h: number; s: number; l: number } {
  const [r, g, b] = [color.r / 255, color.g / 255, color.b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };
  const delta = max - min;
  const saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
  else if (max === g) hue = ((b - r) / delta + 2) * 60;
  else hue = ((r - g) / delta + 4) * 60;
  return { h: hue, s: saturation, l: lightness };
}

const HUE_NAMES = [
  "vermelho",
  "laranja",
  "amarelo",
  "verde-amarelado",
  "verde",
  "verde-azulado",
  "ciano",
  "azul",
  "azul-violeta",
  "violeta",
  "magenta",
  "rosa",
];

// Luminância relativa WCAG, com linearização sRGB por canal.
function relativeLuminance(color: { r: number; g: number; b: number }): number {
  const linearize = (channel: number): number => {
    const scaled = channel / 255;
    return scaled <= 0.03928
      ? scaled / 12.92
      : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linearize(color.r) +
    0.7152 * linearize(color.g) +
    0.0722 * linearize(color.b)
  );
}

// Razão de contraste WCAG entre duas cores (1 = igual, 21 = preto
// sobre branco).
export function contrastRatio(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
): number {
  const luminanceA = relativeLuminance(a);
  const luminanceB = relativeLuminance(b);
  const lighter = Math.max(luminanceA, luminanceB);
  const darker = Math.min(luminanceA, luminanceB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function generateReport(bundle: CaptureBundle, source: string): string {
  const root = largestRoot(bundle);
  const palette = collectPalette(bundle);
  const analysis = bundle.analysis;
  const lines: string[] = [];
  const title = bundle.screens[0]?.title ?? bundle.project.name;

  lines.push(
    `# Visão geral — ${title}`,
    "",
    `Fonte: ${source} · captureMode: ${bundle.captureMode}` +
      `${bundle.browser ? ` (${bundle.browser})` : ""} · ` +
      `${bundle.screens.length} screens · ${bundle.components.length} components`,
    "",
  );

  // Banner social e meta tags.
  lines.push("## Banner social");
  const meta = analysis?.meta ?? {};
  const banner = meta["og:image"] ?? meta["twitter:image"];
  if (banner) {
    lines.push(`- Imagem: ${banner}`);
    if (meta["og:image:width"] && meta["og:image:height"])
      lines.push(
        `- Dimensões declareds: ${meta["og:image:width"]}×${meta["og:image:height"]}`,
      );
    if (meta["og:image:alt"]) lines.push(`- Alt: ${meta["og:image:alt"]}`);
  } else lines.push("- Sem og:image/twitter:image declared.");
  if (meta["og:title"]) lines.push(`- og:title: ${meta["og:title"]}`);
  const description = meta["og:description"] ?? meta.description;
  if (description) lines.push(`- Descrição: ${description}`);
  if (meta["theme-color"]) lines.push(`- theme-color: ${meta["theme-color"]}`);
  lines.push("");

  // Layout: telas, breakpoints e larguras de container.
  lines.push("## Layout");
  for (const screen of bundle.screens) {
    const pageHeight = screen.root.rect?.height;
    lines.push(
      `- ${screen.route} · ${screen.size.name}: viewport ` +
        `${screen.size.width}×${screen.size.height}` +
        (pageHeight ? `, página ${Math.round(pageHeight)}px de height` : ""),
    );
  }
  if (analysis?.css.breakpoints.length)
    lines.push(
      `- Breakpoints no CSS: ${analysis.css.breakpoints
        .map((breakpoint) => `${breakpoint}px`)
        .join(", ")}`,
    );
  if (root) {
    const containers: string[] = [];
    walk(root, (node) => {
      const maxWidth = node.styles["max-width"];
      if (maxWidth && maxWidth !== "none" && pxValue(maxWidth))
        containers.push(maxWidth);
    });
    const top = formatFrequencies(containers, 5);
    if (top) lines.push(`- Larguras máximas de container: ${top}`);
  }
  lines.push("");

  // Tipografia dos nós com texto.
  lines.push("## Tipografia");
  if (root) {
    const families: string[] = [];
    const weights: string[] = [];
    const sizes: string[] = [];
    const fontStyles: string[] = [];
    walkProduct(root, (node) => {
      if (!node.text) return;
      const family = node.styles["font-family"]
        ?.split(",")[0]
        ?.replace(/["']/g, "")
        .trim();
      if (family) families.push(family);
      if (node.styles["font-weight"])
        weights.push(node.styles["font-weight"]);
      const size = pxValue(node.styles["font-size"]);
      if (size) sizes.push(`${Math.round(size)}px`);
      const style = node.styles["font-style"];
      if (style && style !== "normal") fontStyles.push(style);
    });
    for (const [family, count] of frequencies(families).slice(0, 6))
      lines.push(`- Família: ${family} (${count} texts)`);
    lines.push(`- Pesos: ${formatFrequencies(weights) || "não medido"}`);
    lines.push(`- Tamanhos: ${formatFrequencies(sizes, 12)}`);
    if (fontStyles.length)
      lines.push(`- Estilos: ${formatFrequencies(fontStyles)}`);
  }
  lines.push("");

  // Paleta por teoria das cores: cromáticas agrupadas por matiz
  // (baldes de 30°), papéis pela soma de usos, neutras à parte.
  lines.push("## Paleta (teoria das cores)");
  const chromatic = palette.colors.filter((color) => hslOf(color).s > 0.12);
  const neutral = palette.colors.filter((color) => hslOf(color).s <= 0.12);
  const hueGroups = new Map<number, CapturedColor[]>();
  for (const color of chromatic) {
    const bucket = Math.floor(hslOf(color).h / 30) % 12;
    hueGroups.set(bucket, [...(hueGroups.get(bucket) ?? []), color]);
  }
  const rankedGroups = [...hueGroups.entries()]
    .map(([bucket, colors]) => ({
      bucket,
      colors,
      uses: colors.reduce((sum, color) => sum + color.uses, 0),
    }))
    .sort((a, b) => b.uses - a.uses);
  const roles = ["Primária", "Secundária", "Terciária"];
  rankedGroups.slice(0, 3).forEach((group, index) => {
    const representative = [...group.colors].sort((a, b) => b.uses - a.uses)[0];
    const scale = [...group.colors]
      .sort((a, b) => hslOf(b).l - hslOf(a).l)
      .map((color) => color.hex)
      .join(" · ");
    lines.push(
      `- ${roles[index]} (${HUE_NAMES[group.bucket]}): ` +
        `${representative?.hex} (${group.uses} uses) — escala: ${scale}`,
    );
  });
  if (neutral.length) {
    const neutralScale = [...neutral]
      .sort((a, b) => hslOf(b).l - hslOf(a).l)
      .slice(0, 12)
      .map((color) => color.hex)
      .join(" · ");
    lines.push(
      `- Neutra: ${neutral[0]?.hex} (mais usada) — escala: ${neutralScale}`,
    );
  }
  lines.push(
    `- Theme: ${Object.keys(bundle.theme.light).length} variáveis claras, ` +
      `${Object.keys(bundle.theme.dark).length} escuras ` +
      `(padrão: ${bundle.theme.defaultMode ?? "light"})`,
    "",
  );

  // Cores mais usadas, com as variáveis que as declaram.
  lines.push(
    "## Cores",
    `- ${palette.colors.length} cores únicas, ${palette.gradients.length} gradientes`,
  );
  for (const color of palette.colors.slice(0, 20))
    lines.push(
      `- ${color.hex} — ${color.uses} uses` +
        (color.variables.length ? ` (${color.variables.join(", ")})` : ""),
    );
  lines.push("");

  // Ícones: SVGs da maior tela, biblioteca, tamanhos e traço.
  lines.push("## Ícones");
  if (root) {
    const svgs: CaptureNode[] = [];
    walk(root, (node) => {
      if (node.tag === "svg") svgs.push(node);
    });
    const lucide = svgs.filter(
      (node) =>
        node.library?.origin === "lucide" ||
        node.classes.some((name) => name.startsWith("lucide")),
    );
    lines.push(`- ${svgs.length} SVGs na maior screen`);
    if (lucide.length)
      lines.push(`- Biblioteca detectada: Lucide (${lucide.length} ícones)`);
    const iconSizes = formatFrequencies(
      svgs
        .map((node) =>
          node.rect
            ? `${Math.round(node.rect.width)}×${Math.round(node.rect.height)}`
            : "",
        )
        .filter(Boolean),
      6,
    );
    if (iconSizes) lines.push(`- Tamanhos: ${iconSizes}`);
    const strokes: string[] = [];
    for (const svg of svgs)
      walk(svg, (node) => {
        const stroke =
          node.styles["stroke-width"] ?? node.attributes?.["stroke-width"];
        if (stroke) strokes.push(stroke);
      });
    if (strokes.length)
      lines.push(`- Traço (stroke-width): ${formatFrequencies(strokes)}`);
  }
  lines.push("");

  // Espaçamento: base é o maior divisor (8/4/2) que cobre a
  // maioria dos valores medidos.
  lines.push("## Espaçamento");
  if (root) {
    const spacingProperties = [
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "margin-top",
      "margin-bottom",
      "gap",
      "row-gap",
      "column-gap",
    ];
    const values: number[] = [];
    walkProduct(root, (node) => {
      for (const property of spacingProperties) {
        const value = pxValue(node.styles[property]);
        if (value && value > 0) values.push(Math.round(value));
      }
    });
    let base = 1;
    let coverage = 100;
    for (const candidate of [8, 4, 2]) {
      const inside = values.filter((value) => value % candidate === 0).length;
      const percent = values.length ? (inside / values.length) * 100 : 0;
      if (percent >= 65) {
        base = candidate;
        coverage = percent;
        break;
      }
      if (candidate === 2) coverage = percent;
    }
    lines.push(
      `- Base: ${base}px (${coverage.toFixed(0)}% dos espaçamentos são múltiplos)`,
      `- Escala mais usada: ${formatFrequencies(values.map(String), 16).replace(
        /(\d+) \(/g,
        "$1px (",
      )}`,
    );
  }
  lines.push("");

  // Movimento: transições e animações em uso, mais o que o CSS
  // declara (hover, reduced-motion, keyframes).
  lines.push("## Movimento");
  if (root) {
    const durations: string[] = [];
    const easings: string[] = [];
    const animatedProperties: string[] = [];
    const animations: string[] = [];
    walk(root, (node) => {
      const duration = node.styles["transition-duration"];
      if (duration && duration !== "0s") {
        durations.push(duration);
        if (node.styles["transition-timing-function"])
          easings.push(node.styles["transition-timing-function"]);
        if (node.styles["transition-property"])
          animatedProperties.push(node.styles["transition-property"]);
      }
      const animation = node.styles["animation-name"];
      if (animation && animation !== "none")
        animations.push(
          `${animation} ${node.styles["animation-duration"] ?? ""}`.trim(),
        );
    });
    lines.push(
      `- Durações de transição: ${formatFrequencies(durations) || "nenhuma medida"}`,
    );
    if (easings.length)
      lines.push(`- Easings: ${formatFrequencies(easings, 6)}`);
    if (animatedProperties.length)
      lines.push(
        `- Propriedades animadas: ${formatFrequencies(animatedProperties, 6)}`,
      );
    if (animations.length)
      lines.push(`- Animações em uso: ${formatFrequencies(animations)}`);
  }
  if (analysis) {
    lines.push(
      `- Regras :hover no CSS: ${analysis.css.hoverRules}`,
      `- prefers-reduced-motion: ${
        analysis.css.reducedMotion
          ? "respeitado (há regra)"
          : "sem regra encontrada"
      }`,
    );
    if (analysis.css.animations.length)
      lines.push(
        `- @keyframes definidos: ${analysis.css.animations.join(", ")}`,
      );
  }
  lines.push("");

  // Contraste WCAG: pares texto/fundo herdando o fundo opaco mais
  // próximo; AA é 4.5:1, ou 3:1 para texto grande.
  lines.push("## Contraste (WCAG)");
  if (root) {
    interface ContrastPair {
      selector: string;
      text: string;
      background: string;
      ratio: number;
      large: boolean;
    }
    const pairs = new Map<string, ContrastPair>();
    const defaultTheme =
      bundle.theme.defaultMode === "dark"
        ? bundle.theme.dark
        : bundle.theme.light;
    const pageBackground = parseColor(defaultTheme["--page"]) ?? {
      r: 255,
      g: 255,
      b: 255,
      a: 1,
    };
    const visit = (
      node: CaptureNode,
      inherited: { r: number; g: number; b: number },
    ): void => {
      let background = inherited;
      const own = parseColor(node.styles["background-color"]);
      if (own && own.a > 0.85) background = { r: own.r, g: own.g, b: own.b };
      if (node.text?.trim() && !node.hidden) {
        const textColor = parseColor(node.styles.color);
        if (textColor && textColor.a > 0) {
          const size = pxValue(node.styles["font-size"]) ?? 16;
          const weight = Number(node.styles["font-weight"] ?? 400);
          const selector =
            `${node.tag}${node.id ? `#${node.id}` : ""}` +
            `${node.classes.length ? `.${node.classes[0]}` : ""}`;
          const key =
            `${selector}|${node.styles.color}|` +
            `${background.r},${background.g},${background.b}`;
          pairs.set(key, {
            selector,
            text: node.styles.color ?? "",
            background: `rgb(${background.r}, ${background.g}, ${background.b})`,
            ratio: contrastRatio(textColor, background),
            large: size >= 24 || (size >= 18.66 && weight >= 700),
          });
        }
      }
      for (const child of node.children) visit(child, background);
    };
    visit(root, pageBackground);
    const ranked = [...pairs.values()].sort((a, b) => a.ratio - b.ratio);
    const failures = ranked.filter(
      (pair) => pair.ratio < (pair.large ? 3 : 4.5),
    );
    lines.push(
      `- ${ranked.length} pares text/background medidos: ` +
        `${ranked.length - failures.length} OK (AA), ` +
        `${failures.length} abaixo do AA`,
    );
    for (const pair of ranked.slice(0, 10))
      lines.push(
        `- ${pair.selector}: ${pair.text} sobre ${pair.background} = ` +
          `${pair.ratio.toFixed(2)}:1 ` +
          `${pair.ratio >= (pair.large ? 3 : 4.5) ? "OK" : "FALHA AA"}` +
          `${pair.large ? " (text grande)" : ""}`,
      );
  }
  lines.push("");

  // Peso da página, quando a captura mediu recursos.
  lines.push("## Peso da página");
  if (analysis?.resources.length) {
    const total = analysis.resources.reduce(
      (sum, resource) => sum + resource.bytes,
      0,
    );
    lines.push(
      `- Total transferido: ${(total / 1024).toFixed(0)} KB em ` +
        `${analysis.resources.length} resources`,
    );
    const byType = new Map<string, number>();
    for (const resource of analysis.resources)
      byType.set(
        resource.kind,
        (byType.get(resource.kind) ?? 0) + resource.bytes,
      );
    for (const [type, bytes] of [...byType.entries()].sort(
      (a, b) => b[1] - a[1],
    ))
      lines.push(`- ${type}: ${(bytes / 1024).toFixed(0)} KB`);
    for (const resource of [...analysis.resources]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 5))
      lines.push(
        `- Maior recurso: ${resource.name.split("/").pop()} ` +
          `(${(resource.bytes / 1024).toFixed(0)} KB)`,
      );
  } else {
    lines.push(
      "- Não medido nesta captureMode (peso de resources só o browser " +
        "mede; rode com Playwright).",
    );
  }
  lines.push("");

  // CSS e tamanho da árvore.
  lines.push("## CSS");
  if (analysis)
    lines.push(
      `- Folhas de estilo: ${analysis.css.sheets}`,
      `- Regras: ${analysis.css.rules}`,
      `- Regras :hover: ${analysis.css.hoverRules}`,
    );
  if (root) {
    let nodes = 0;
    const classes = new Set<string>();
    walk(root, (node) => {
      nodes += 1;
      for (const name of node.classes) classes.add(name);
    });
    lines.push(
      `- Nós na maior screen: ${nodes}`,
      `- Classes distintas: ${classes.size}`,
    );
  }
  lines.push(
    `- Variáveis do theme: ${Object.keys(bundle.theme.light).length} claras / ` +
      `${Object.keys(bundle.theme.dark).length} escuras`,
    "",
  );
  return `${lines.join("\n")}\n`;
}

// O PDF é o mesmo markdown paginado, com o título da primeira
// linha como título da página.
export function generateReportPdf(
  bundle: CaptureBundle,
  source: string,
): Buffer {
  const markdown = generateReport(bundle, source);
  const [firstLine, ...rest] = markdown.split("\n");
  return textPdf(firstLine?.replace(/^# /, "") ?? "Visão geral", rest);
}
