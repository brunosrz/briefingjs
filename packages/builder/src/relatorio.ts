// Relatório de análise do produto capturado — a "Visão geral"
// que a extensão de análise mostrada pelo Bruno entrega e ele
// cobrou termos também: banner social, layout, tipografia,
// paleta por teoria das cores, cores, ícones, espaçamento,
// movimento, contraste WCAG, peso da página e infos de CSS.
// Tudo medido da captura real; o que a captura não mediu, o
// relatório diz que não mediu.

import { type CorCapturada, coletarPaleta, parseCor } from "./cores.js";
import { pdfDeTexto } from "./pdf.js";
import type { Bundle, No } from "./types.js";

function maiorTela(bundle: Bundle): No | undefined {
  return [...bundle.telas].sort(
    (a, b) => b.tamanho.largura - a.tamanho.largura,
  )[0]?.raiz;
}

function andar(no: No, visita: (no: No) => void): void {
  visita(no);
  for (const filho of no.filhos) andar(filho, visita);
}

// Monaco/xterm têm design system próprio: fora das estatísticas
// de tipografia/espaçamento do produto.
function andarProduto(no: No, visita: (no: No) => void): void {
  if (no.id === "monaco" || no.id === "xterm") return;
  visita(no);
  for (const filho of no.filhos) andarProduto(filho, visita);
}

function frequencias(valores: string[]): [string, number][] {
  const mapa = new Map<string, number>();
  for (const valor of valores) mapa.set(valor, (mapa.get(valor) ?? 0) + 1);
  return [...mapa.entries()].sort((a, b) => b[1] - a[1]);
}

const px = (valor: string | undefined): number | null => {
  const m = valor?.match(/^(-?[\d.]+)px$/);
  return m ? Number(m[1]) : null;
};

function hsl(cor: CorCapturada): { h: number; s: number; l: number } {
  const r = cor.r / 255;
  const g = cor.g / 255;
  const b = cor.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

const NOMES_MATIZ = [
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

function luminancia(cor: { r: number; g: number; b: number }): number {
  const canal = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(cor.r) + 0.7152 * canal(cor.g) + 0.0722 * canal(cor.b);
}

export function contraste(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function gerarRelatorio(bundle: Bundle, fonte: string): string {
  const raiz = maiorTela(bundle);
  const paleta = coletarPaleta(bundle);
  const analise = bundle.analise;
  const linhas: string[] = [];
  const titulo = bundle.telas[0]?.titulo ?? bundle.projeto.nome;
  linhas.push(`# Visão geral — ${titulo}`);
  linhas.push("");
  linhas.push(
    `Fonte: ${fonte} · captura: ${bundle.captura}` +
      `${bundle.navegador ? ` (${bundle.navegador})` : ""} · ` +
      `${bundle.telas.length} telas · ${bundle.componentes.length} componentes`,
  );
  linhas.push("");

  // Banner social + meta
  linhas.push("## Banner social");
  const meta = analise?.meta ?? {};
  const banner = meta["og:image"] ?? meta["twitter:image"];
  if (banner) {
    linhas.push(`- Imagem: ${banner}`);
    if (meta["og:image:width"] && meta["og:image:height"])
      linhas.push(
        `- Dimensões declaradas: ${meta["og:image:width"]}×${meta["og:image:height"]}`,
      );
    if (meta["og:image:alt"]) linhas.push(`- Alt: ${meta["og:image:alt"]}`);
  } else linhas.push("- Sem og:image/twitter:image declarado.");
  if (meta["og:title"]) linhas.push(`- og:title: ${meta["og:title"]}`);
  const descricao = meta["og:description"] ?? meta.description;
  if (descricao) linhas.push(`- Descrição: ${descricao}`);
  if (meta["theme-color"]) linhas.push(`- theme-color: ${meta["theme-color"]}`);
  linhas.push("");

  // Layout
  linhas.push("## Layout");
  for (const tela of bundle.telas) {
    const alturaPagina = tela.raiz.retangulo?.altura;
    linhas.push(
      `- ${tela.rota} · ${tela.tamanho.nome}: viewport ${tela.tamanho.largura}×${tela.tamanho.altura}` +
        (alturaPagina
          ? `, página ${Math.round(alturaPagina)}px de altura`
          : ""),
    );
  }
  if (analise?.css.breakpoints.length)
    linhas.push(
      `- Breakpoints no CSS: ${analise.css.breakpoints.map((b) => `${b}px`).join(", ")}`,
    );
  if (raiz) {
    const containers: string[] = [];
    andar(raiz, (no) => {
      const max = no.estilos["max-width"];
      if (max && max !== "none" && px(max)) containers.push(max);
    });
    const topo = frequencias(containers).slice(0, 5);
    if (topo.length)
      linhas.push(
        `- Larguras máximas de container: ${topo.map(([v, n]) => `${v} (${n}×)`).join(", ")}`,
      );
  }
  linhas.push("");

  // Tipografia
  linhas.push("## Tipografia");
  if (raiz) {
    const familias: string[] = [];
    const pesos: string[] = [];
    const tamanhos: string[] = [];
    const estilosFonte: string[] = [];
    andarProduto(raiz, (no) => {
      if (!no.texto) return;
      const familia = no.estilos["font-family"]
        ?.split(",")[0]
        ?.replace(/["']/g, "")
        .trim();
      if (familia) familias.push(familia);
      if (no.estilos["font-weight"]) pesos.push(no.estilos["font-weight"]);
      const tamanho = px(no.estilos["font-size"]);
      if (tamanho) tamanhos.push(`${Math.round(tamanho)}px`);
      if (no.estilos["font-style"] && no.estilos["font-style"] !== "normal")
        estilosFonte.push(no.estilos["font-style"]);
    });
    for (const [familia, n] of frequencias(familias).slice(0, 6))
      linhas.push(`- Família: ${familia} (${n} textos)`);
    linhas.push(
      `- Pesos: ${
        frequencias(pesos)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ") || "não medido"
      }`,
    );
    linhas.push(
      `- Tamanhos: ${frequencias(tamanhos)
        .slice(0, 12)
        .map(([v, n]) => `${v} (${n}×)`)
        .join(", ")}`,
    );
    if (estilosFonte.length)
      linhas.push(
        `- Estilos: ${frequencias(estilosFonte)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ")}`,
      );
  }
  linhas.push("");

  // Paleta por teoria das cores
  linhas.push("## Paleta (teoria das cores)");
  const cromaticas = paleta.cores.filter((cor) => hsl(cor).s > 0.12);
  const neutras = paleta.cores.filter((cor) => hsl(cor).s <= 0.12);
  const grupos = new Map<number, CorCapturada[]>();
  for (const cor of cromaticas) {
    const balde = Math.floor(hsl(cor).h / 30) % 12;
    grupos.set(balde, [...(grupos.get(balde) ?? []), cor]);
  }
  const gruposOrdenados = [...grupos.entries()]
    .map(([balde, cores]) => ({
      balde,
      cores,
      usos: cores.reduce((soma, cor) => soma + cor.usos, 0),
    }))
    .sort((a, b) => b.usos - a.usos);
  const papeis = ["Primária", "Secundária", "Terciária"];
  gruposOrdenados.slice(0, 3).forEach((grupo, i) => {
    const representativa = [...grupo.cores].sort((a, b) => b.usos - a.usos)[0];
    const escala = [...grupo.cores]
      .sort((a, b) => hsl(b).l - hsl(a).l)
      .map((cor) => cor.hex)
      .join(" · ");
    linhas.push(
      `- ${papeis[i]} (${NOMES_MATIZ[grupo.balde]}): ${representativa?.hex} ` +
        `(${grupo.usos} usos) — escala: ${escala}`,
    );
  });
  if (neutras.length) {
    const escalaNeutra = [...neutras]
      .sort((a, b) => hsl(b).l - hsl(a).l)
      .slice(0, 12)
      .map((cor) => cor.hex)
      .join(" · ");
    linhas.push(
      `- Neutra: ${neutras[0]?.hex} (mais usada) — escala: ${escalaNeutra}`,
    );
  }
  linhas.push(
    `- Theme: ${Object.keys(bundle.theme.claro).length} variáveis claras, ` +
      `${Object.keys(bundle.theme.escuro).length} escuras (padrão: ${bundle.theme.padrao ?? "claro"})`,
  );
  linhas.push("");

  // Cores
  linhas.push("## Cores");
  linhas.push(
    `- ${paleta.cores.length} cores únicas, ${paleta.gradientes.length} gradientes`,
  );
  for (const cor of paleta.cores.slice(0, 20))
    linhas.push(
      `- ${cor.hex} — ${cor.usos} usos` +
        (cor.variaveis.length ? ` (${cor.variaveis.join(", ")})` : ""),
    );
  linhas.push("");

  // Ícones
  linhas.push("## Ícones");
  if (raiz) {
    const svgs: No[] = [];
    andar(raiz, (no) => {
      if (no.tag === "svg") svgs.push(no);
    });
    const lucide = svgs.filter(
      (no) =>
        no.biblioteca?.origem === "lucide" ||
        no.classes.some((c) => c.startsWith("lucide")),
    );
    linhas.push(`- ${svgs.length} SVGs na maior tela`);
    if (lucide.length)
      linhas.push(`- Biblioteca detectada: Lucide (${lucide.length} ícones)`);
    const tamanhosIcone = frequencias(
      svgs
        .map((no) =>
          no.retangulo
            ? `${Math.round(no.retangulo.largura)}×${Math.round(no.retangulo.altura)}`
            : "",
        )
        .filter(Boolean),
    ).slice(0, 6);
    if (tamanhosIcone.length)
      linhas.push(
        `- Tamanhos: ${tamanhosIcone.map(([v, n]) => `${v} (${n}×)`).join(", ")}`,
      );
    const tracos: string[] = [];
    for (const svg of svgs)
      andar(svg, (no) => {
        const traco =
          no.estilos["stroke-width"] ?? no.atributos?.["stroke-width"];
        if (traco) tracos.push(traco);
      });
    if (tracos.length)
      linhas.push(
        `- Traço (stroke-width): ${frequencias(tracos)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ")}`,
      );
  }
  linhas.push("");

  // Espaçamento
  linhas.push("## Espaçamento");
  if (raiz) {
    const valores: number[] = [];
    andarProduto(raiz, (no) => {
      for (const prop of [
        "padding-top",
        "padding-right",
        "padding-bottom",
        "padding-left",
        "margin-top",
        "margin-bottom",
        "gap",
        "row-gap",
        "column-gap",
      ]) {
        const valor = px(no.estilos[prop]);
        if (valor && valor > 0) valores.push(Math.round(valor));
      }
    });
    const freq = frequencias(valores.map(String));
    // Base = maior divisor (8/4/2) que cobre a maioria dos usos.
    let base = 1;
    let cobertura = 100;
    for (const candidata of [8, 4, 2]) {
      const dentro = valores.filter((v) => v % candidata === 0).length;
      const pct = valores.length ? (dentro / valores.length) * 100 : 0;
      if (pct >= 65) {
        base = candidata;
        cobertura = pct;
        break;
      }
      if (candidata === 2) cobertura = pct;
    }
    linhas.push(
      `- Base: ${base}px (${cobertura.toFixed(0)}% dos espaçamentos são múltiplos)`,
    );
    linhas.push(
      `- Escala mais usada: ${freq
        .slice(0, 16)
        .map(([v, n]) => `${v}px (${n}×)`)
        .join(", ")}`,
    );
  }
  linhas.push("");

  // Movimento
  linhas.push("## Movimento");
  if (raiz) {
    const duracoes: string[] = [];
    const easings: string[] = [];
    const propriedades: string[] = [];
    const animacoesUso: string[] = [];
    andar(raiz, (no) => {
      const duracao = no.estilos["transition-duration"];
      if (duracao && duracao !== "0s") {
        duracoes.push(duracao);
        if (no.estilos["transition-timing-function"])
          easings.push(no.estilos["transition-timing-function"]);
        if (no.estilos["transition-property"])
          propriedades.push(no.estilos["transition-property"]);
      }
      const animacao = no.estilos["animation-name"];
      if (animacao && animacao !== "none")
        animacoesUso.push(
          `${animacao} ${no.estilos["animation-duration"] ?? ""}`.trim(),
        );
    });
    linhas.push(
      `- Durações de transição: ${
        frequencias(duracoes)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ") || "nenhuma medida"
      }`,
    );
    if (easings.length)
      linhas.push(
        `- Easings: ${frequencias(easings)
          .slice(0, 6)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ")}`,
      );
    if (propriedades.length)
      linhas.push(
        `- Propriedades animadas: ${frequencias(propriedades)
          .slice(0, 6)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ")}`,
      );
    if (animacoesUso.length)
      linhas.push(
        `- Animações em uso: ${frequencias(animacoesUso)
          .map(([v, n]) => `${v} (${n}×)`)
          .join(", ")}`,
      );
  }
  if (analise) {
    linhas.push(`- Regras :hover no CSS: ${analise.css.regrasHover}`);
    linhas.push(
      `- prefers-reduced-motion: ${analise.css.reduzMovimento ? "respeitado (há regra)" : "sem regra encontrada"}`,
    );
    if (analise.css.animacoes.length)
      linhas.push(
        `- @keyframes definidos: ${analise.css.animacoes.join(", ")}`,
      );
  }
  linhas.push("");

  // Contraste WCAG
  linhas.push("## Contraste (WCAG)");
  if (raiz) {
    interface Par {
      seletor: string;
      texto: string;
      fundo: string;
      razao: number;
      grande: boolean;
    }
    const pares = new Map<string, Par>();
    const fundoPadrao = parseCor(
      bundle.theme.padrao === "claro"
        ? bundle.theme.claro["--page"]
        : bundle.theme.escuro["--page"],
    ) ?? { r: 255, g: 255, b: 255, a: 1 };
    const visitar = (
      no: No,
      fundo: { r: number; g: number; b: number },
    ): void => {
      let fundoAtual = fundo;
      const fundoNo = parseCor(no.estilos["background-color"]);
      if (fundoNo && fundoNo.a > 0.85)
        fundoAtual = { r: fundoNo.r, g: fundoNo.g, b: fundoNo.b };
      if (no.texto?.trim() && !no.oculto) {
        const corTexto = parseCor(no.estilos.color);
        if (corTexto && corTexto.a > 0) {
          const tamanho = px(no.estilos["font-size"]) ?? 16;
          const peso = Number(no.estilos["font-weight"] ?? 400);
          const grande = tamanho >= 24 || (tamanho >= 18.66 && peso >= 700);
          const seletor = `${no.tag}${no.id ? `#${no.id}` : ""}${no.classes.length ? `.${no.classes[0]}` : ""}`;
          const chave = `${seletor}|${no.estilos.color}|${fundoAtual.r},${fundoAtual.g},${fundoAtual.b}`;
          pares.set(chave, {
            seletor,
            texto: no.estilos.color ?? "",
            fundo: `rgb(${fundoAtual.r}, ${fundoAtual.g}, ${fundoAtual.b})`,
            razao: contraste(corTexto, fundoAtual),
            grande,
          });
        }
      }
      for (const filho of no.filhos) visitar(filho, fundoAtual);
    };
    visitar(raiz, fundoPadrao);
    const lista = [...pares.values()].sort((a, b) => a.razao - b.razao);
    const falhas = lista.filter((par) => par.razao < (par.grande ? 3 : 4.5));
    linhas.push(
      `- ${lista.length} pares texto/fundo medidos: ${lista.length - falhas.length} OK (AA), ${falhas.length} abaixo do AA`,
    );
    for (const par of lista.slice(0, 10))
      linhas.push(
        `- ${par.seletor}: ${par.texto} sobre ${par.fundo} = ${par.razao.toFixed(2)}:1 ` +
          `${par.razao >= (par.grande ? 3 : 4.5) ? "OK" : "FALHA AA"}${par.grande ? " (texto grande)" : ""}`,
      );
  }
  linhas.push("");

  // Peso da página
  linhas.push("## Peso da página");
  if (analise?.recursos.length) {
    const total = analise.recursos.reduce((soma, r) => soma + r.bytes, 0);
    linhas.push(
      `- Total transferido: ${(total / 1024).toFixed(0)} KB em ${analise.recursos.length} recursos`,
    );
    const porTipo = new Map<string, number>();
    for (const recurso of analise.recursos)
      porTipo.set(
        recurso.tipo,
        (porTipo.get(recurso.tipo) ?? 0) + recurso.bytes,
      );
    for (const [tipo, bytes] of [...porTipo.entries()].sort(
      (a, b) => b[1] - a[1],
    ))
      linhas.push(`- ${tipo}: ${(bytes / 1024).toFixed(0)} KB`);
    const maiores = [...analise.recursos]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 5);
    for (const recurso of maiores)
      linhas.push(
        `- Maior recurso: ${recurso.nome.split("/").pop()} (${(recurso.bytes / 1024).toFixed(0)} KB)`,
      );
  } else {
    linhas.push(
      "- Não medido nesta captura (peso de recursos só o navegador mede; rode com Playwright).",
    );
  }
  linhas.push("");

  // CSS
  linhas.push("## CSS");
  if (analise) {
    linhas.push(`- Folhas de estilo: ${analise.css.folhas}`);
    linhas.push(`- Regras: ${analise.css.regras}`);
    linhas.push(`- Regras :hover: ${analise.css.regrasHover}`);
  }
  if (raiz) {
    let nos = 0;
    const classes = new Set<string>();
    andar(raiz, (no) => {
      nos += 1;
      for (const classe of no.classes) classes.add(classe);
    });
    linhas.push(`- Nós na maior tela: ${nos}`);
    linhas.push(`- Classes distintas: ${classes.size}`);
  }
  linhas.push(
    `- Variáveis do theme: ${Object.keys(bundle.theme.claro).length} claras / ${Object.keys(bundle.theme.escuro).length} escuras`,
  );
  linhas.push("");
  return `${linhas.join("\n")}\n`;
}

export function gerarRelatorioPdf(bundle: Bundle, fonte: string): Buffer {
  const markdown = gerarRelatorio(bundle, fonte);
  const titulo = markdown.split("\n")[0]?.replace(/^# /, "") ?? "Visão geral";
  return pdfDeTexto(titulo, markdown.split("\n").slice(1));
}
