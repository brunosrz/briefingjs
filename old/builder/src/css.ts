// CSS sem navegador: parser de regras, cascata, variáveis de
// theme e intérprete das classes utilitárias do Tailwind mais
// comuns. Quando há navegador, quem manda é o computed style de
// verdade (browser.ts); isto aqui é o fallback — mas fallback
// fiel: @media avaliado no tamanho da tela, seletor completo
// (ancestral, atributo, estrutural, irmão), variável local,
// @layer com a prioridade da cascata de verdade (regra sem layer
// vence regra em layer — era o bug do labs/tanstack: o @layer theme
// do Tailwind sobrescrevia o --font-sans/--font-mono do site e o
// .fig saía com -apple-system/ui-monospace), !important e
// ::before/::after como nós.

import { dividirTopo } from "./preprocessar.js";
import type { Estilos, Theme } from "./types.js";

export interface Regra {
  seletor: string;
  declaracoes: Estilos;
  // Propriedades declaradas com !important nesta regra.
  importantes?: Set<string>;
  ordem: number;
  // @layer que envolve a regra: posição da layer na ordem de
  // declaração (menor = declarada antes = menor prioridade normal).
  // Ausente = regra sem layer, que vence qualquer layer.
  camada?: number;
  // Nome da @layer ("theme", "properties", "utilities"...): é a
  // evidência de origem pra separar variável de biblioteca
  // (Tailwind) de variável do projeto no theme.
  nomeCamada?: string;
  // Esquema forçado pelo @media (prefers-color-scheme) que envolve a regra.
  esquema?: "claro" | "escuro";
  // Condição @media completa que envolve a regra (largura etc.).
  media?: string;
}

function declaracoesDe(corpo: string): {
  declaracoes: Estilos;
  importantes: Set<string>;
} {
  const declaracoes: Estilos = {};
  const importantes = new Set<string>();
  for (const parte of dividirTopo(corpo, ";")) {
    const sep = parte.indexOf(":");
    if (sep === -1) continue;
    const bruto = parte.slice(0, sep).trim();
    // Custom property é sensível a caixa; o resto não.
    const prop = bruto.startsWith("--") ? bruto : bruto.toLowerCase();
    let valor = parte.slice(sep + 1).trim();
    if (!prop || !valor) continue;
    if (/!important\s*$/i.test(valor)) {
      importantes.add(prop);
      valor = valor.replace(/!important\s*$/i, "").trim();
    }
    declaracoes[prop] = valor;
  }
  return { declaracoes, importantes };
}

// camadas: registro compartilhado entre folhas da mesma página —
// a ordem de declaração de @layer é global no documento, então
// quem concatena vários parseCss passa o mesmo mapa.
export function parseCss(
  css: string,
  ordemInicial = 0,
  camadas: Map<string, number> = new Map(),
): Regra[] {
  const limpo = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]+;/g, "")
    .replace(/@charset[^;]+;/g, "");
  const regras: Regra[] = [];
  let ordem = ordemInicial;
  let anonimas = 0;
  const registrarCamada = (nome: string): number => {
    const existente = camadas.get(nome);
    if (existente !== undefined) return existente;
    const posicao = camadas.size;
    camadas.set(nome, posicao);
    return posicao;
  };
  // Declaração solta "@layer theme, base, utilities;" fixa a ordem
  // das layers mesmo sem bloco.
  const registrarDeclaracoes = (trecho: string) => {
    for (const parte of trecho.split(";")) {
      const m = parte.trim().match(/^@layer\b\s*([\s\S]*)$/i);
      if (!m) continue;
      for (const nome of (m[1] ?? "").split(",")) {
        const limpoNome = nome.trim();
        if (limpoNome) registrarCamada(limpoNome);
      }
    }
  };
  const andar = (
    texto: string,
    esquema?: "claro" | "escuro",
    media?: string,
    camada?: number,
    nomeCamada?: string,
  ) => {
    let i = 0;
    while (i < texto.length) {
      const abre = texto.indexOf("{", i);
      if (abre === -1) {
        registrarDeclaracoes(texto.slice(i));
        break;
      }
      // Prelúdio pode trazer lixo antes (ex.: @import resolvido fora).
      const bruto = texto.slice(i, abre);
      const partes = bruto.split(";");
      registrarDeclaracoes(partes.slice(0, -1).join(";"));
      const seletor = (partes.at(-1) ?? "").trim();
      let profundidade = 1;
      let j = abre + 1;
      let aspas: string | null = null;
      while (j < texto.length && profundidade > 0) {
        const c = texto[j] ?? "";
        if (aspas) {
          if (c === "\\") j++;
          else if (c === aspas) aspas = null;
        } else if (c === '"' || c === "'") aspas = c;
        else if (c === "{") profundidade++;
        else if (c === "}") profundidade--;
        j++;
      }
      const corpo = texto.slice(abre + 1, j - 1);
      const atMedia = seletor.match(/^@media\b\s*([\s\S]*)$/i);
      const atLayer = seletor.match(/^@layer\b\s*([\s\S]*)$/i);
      if (
        atMedia ||
        atLayer ||
        seletor.startsWith("@supports") ||
        seletor.startsWith("@container") ||
        seletor.startsWith("@scope")
      ) {
        const condicao = atMedia?.[1]?.trim();
        const esquemaMedia = condicao?.match(
          /prefers-color-scheme\s*:\s*(dark|light)/i,
        );
        // @layer nome { } / @layer { } (anônima) / aninhada vira
        // "pai.filha": a posição é a da primeira declaração.
        let camadaFilha = camada;
        let nomeFilha = nomeCamada;
        if (atLayer) {
          const nome = (atLayer[1] ?? "").trim() || `anonima-${anonimas++}`;
          nomeFilha = nomeCamada ? `${nomeCamada}.${nome}` : nome;
          camadaFilha = registrarCamada(nomeFilha);
        }
        andar(
          corpo,
          esquemaMedia
            ? (esquemaMedia[1] ?? "").toLowerCase() === "dark"
              ? "escuro"
              : "claro"
            : esquema,
          condicao ? (media ? `${media} and ${condicao}` : condicao) : media,
          camadaFilha,
          nomeFilha,
        );
      } else if (!seletor.startsWith("@") && seletor) {
        const { declaracoes, importantes } = declaracoesDe(corpo);
        for (const um of dividirTopo(seletor)) {
          regras.push({
            seletor: um,
            declaracoes,
            ...(importantes.size ? { importantes } : {}),
            ordem: ordem++,
            ...(camada !== undefined ? { camada } : {}),
            ...(nomeCamada ? { nomeCamada } : {}),
            ...(esquema ? { esquema } : {}),
            ...(media ? { media } : {}),
          });
        }
      } else if (seletor.startsWith("@theme")) {
        // Tailwind v4: @theme { --color-*: ... } vira variáveis :root.
        const { declaracoes } = declaracoesDe(corpo);
        const vars = Object.fromEntries(
          Object.entries(declaracoes).filter(([k]) => k.startsWith("--")),
        );
        regras.push({
          seletor: ":root",
          declaracoes: vars,
          ordem: ordem++,
          // @theme do Tailwind v4 compila pra @layer theme; na
          // fonte, quem declarou foi o projeto ("@theme" ≠ camada
          // "theme" do CSS buildado, que mistura biblioteca).
          camada: camada ?? registrarCamada("theme"),
          nomeCamada: nomeCamada ?? "@theme",
          ...(esquema ? { esquema } : {}),
          ...(media ? { media } : {}),
        });
      }
      i = j;
    }
  };
  andar(limpo);
  return regras;
}

// Prioridade da cascata pra aplicar em ordem crescente (quem
// aplica por último vence): layer declarada antes perde pra layer
// declarada depois, e regra SEM layer vence qualquer layer —
// layer vem antes de especificidade. É o que faz o :root do site
// vencer o @layer theme do Tailwind (--font-sans do labs/tanstack).
function prioridadeNormal(a: Regra, b: Regra): number {
  const camadaA = a.camada ?? Number.MAX_SAFE_INTEGER;
  const camadaB = b.camada ?? Number.MAX_SAFE_INTEGER;
  return (
    camadaA - camadaB ||
    especificidade(a.seletor) - especificidade(b.seletor) ||
    a.ordem - b.ordem
  );
}

// !important inverte a layer: importante em layer vence importante
// sem layer, e layer declarada antes vence a de depois.
function prioridadeImportante(a: Regra, b: Regra): number {
  const camadaA = a.camada ?? Number.MAX_SAFE_INTEGER;
  const camadaB = b.camada ?? Number.MAX_SAFE_INTEGER;
  return (
    camadaB - camadaA ||
    especificidade(a.seletor) - especificidade(b.seletor) ||
    a.ordem - b.ordem
  );
}

// O :root nem sempre é o claro: site dark-first declara o escuro no
// :root e o claro em html[data-tema="claro"] (foi o bug do lab
// labs/html: escuro caiu no slot claro e o claro ficou vazio).
// Classifica cada regra pelo marcador explícito (data-tema/data-theme/
// data-mode, classe .dark/.light/.claro/.escuro ou @media
// prefers-color-scheme); o :root sem marcador é a base, e a base
// pertence ao esquema que NÃO tem override explícito.
const MARCADOR_CLARO =
  /\[data-(?:tema|theme|mode|color-scheme)\s*=\s*["']?(?:claro|light)["']?\]|\.(?:light|claro)\b/i;
const MARCADOR_ESCURO =
  /\[data-(?:tema|theme|mode|color-scheme)\s*=\s*["']?(?:escuro|dark)["']?\]|\.(?:dark|escuro)\b/i;

// Origem de variável de theme (issue #4): biblioteca não é theme
// do projeto. Evidência, nesta ordem: namespace de biblioteca
// (--tw-* Tailwind, --vscode-*/--monaco-* Monaco, --radix-* Radix);
// camada gerada por biblioteca (@layer theme/properties do
// Tailwind v4 no CSS buildado); o resto é projeto — :root sem
// layer, @theme declarado na fonte, camada própria do projeto.
// Override do projeto (sem layer) sobre variável de biblioteca
// promove a variável a projeto: é o --font-sans do labs/tanstack.
const PREFIXO_BIBLIOTECA = /^--(tw|vscode|monaco|radix)-/;
const CAMADA_BIBLIOTECA = /^(theme|properties)(\.|$)/;

export function origemVariavel(
  nome: string,
  nomeCamada: string | undefined,
): { origem: "projeto" | "biblioteca"; evidencia: string } {
  if (PREFIXO_BIBLIOTECA.test(nome))
    return { origem: "biblioteca", evidencia: `namespace de biblioteca (${nome.split("-").slice(0, 3).join("-")}-*)` };
  if (nomeCamada && CAMADA_BIBLIOTECA.test(nomeCamada))
    return { origem: "biblioteca", evidencia: `@layer ${nomeCamada} (gerada por biblioteca no CSS buildado)` };
  if (nomeCamada === "@theme")
    return { origem: "projeto", evidencia: "@theme declarado no CSS fonte do projeto" };
  if (nomeCamada)
    return { origem: "projeto", evidencia: `@layer ${nomeCamada} do CSS capturado` };
  return { origem: "projeto", evidencia: ":root sem layer no CSS capturado" };
}

export function extrairTheme(regras: Regra[]): Theme {
  // Declarações por variável, já na prioridade da cascata (quem
  // aplica por último vence): @layer theme do Tailwind não pode
  // sobrescrever variável que o site declarou sem layer.
  interface Declaracao {
    alvo: "base" | "claro" | "escuro";
    valor: string;
    origem: "projeto" | "biblioteca";
    evidencia: string;
  }
  const porVariavel = new Map<string, Declaracao[]>();
  let temClaro = false;
  let temEscuro = false;
  for (const regra of [...regras].sort(prioridadeNormal)) {
    const vars = Object.entries(regra.declaracoes).filter(([k]) =>
      k.startsWith("--"),
    );
    if (vars.length === 0) continue;
    const alvo =
      regra.esquema === "claro" || MARCADOR_CLARO.test(regra.seletor)
        ? "claro"
        : regra.esquema === "escuro" || MARCADOR_ESCURO.test(regra.seletor)
          ? "escuro"
          : regra.seletor === ":root" || regra.seletor === "html" || regra.seletor === ":host"
            ? "base"
            : null;
    if (!alvo) {
      // @layer properties declara --tw-* em `*,:before,...`, fora
      // do :root: não entra no theme, mas conta como biblioteca
      // separada pra contagem bater com a fonte.
      for (const [nome, valor] of vars) {
        const { origem, evidencia } = origemVariavel(nome, regra.nomeCamada);
        if (origem !== "biblioteca") continue;
        const lista = porVariavel.get(nome) ?? [];
        lista.push({ alvo: "base", valor, origem, evidencia });
        porVariavel.set(nome, lista);
      }
      continue;
    }
    for (const [nome, valor] of vars) {
      const { origem, evidencia } = origemVariavel(nome, regra.nomeCamada);
      const lista = porVariavel.get(nome) ?? [];
      lista.push({ alvo, valor, origem, evidencia });
      porVariavel.set(nome, lista);
    }
  }

  const base: Record<string, string> = {};
  const claro: Record<string, string> = {};
  const escuro: Record<string, string> = {};
  const origens: Record<string, string> = {};
  const bibliotecaVars: string[] = [];
  for (const [nome, declaracoes] of porVariavel) {
    const doProjeto = declaracoes.filter((d) => d.origem === "projeto");
    if (doProjeto.length === 0) {
      bibliotecaVars.push(nome);
      continue;
    }
    // Só declaração do projeto entra no theme; valor de biblioteca
    // da mesma variável é o default que o projeto sobrescreveu.
    for (const d of doProjeto) {
      if (d.alvo === "claro") { claro[nome] = d.valor; temClaro = true; }
      else if (d.alvo === "escuro") { escuro[nome] = d.valor; temEscuro = true; }
      else base[nome] = d.valor;
    }
    const ultima = doProjeto.at(-1);
    origens[nome] = declaracoes.some((d) => d.origem === "biblioteca")
      ? `${ultima?.evidencia}; sobrescreve default de biblioteca`
      : (ultima?.evidencia ?? "CSS capturado");
  }
  bibliotecaVars.sort();
  const extras = {
    ...(Object.keys(origens).length ? { origens } : {}),
    ...(bibliotecaVars.length ? { bibliotecaVars } : {}),
  };
  // Override herda da base o que não redefine (ex.: --amber só no :root
  // vale pros dois). A base é o padrão do site: se só o claro tem
  // override, o padrão é escuro, e vice-versa.
  if (temClaro && !temEscuro) {
    return {
      claro: { ...base, ...claro },
      escuro: { ...base },
      padrao: "escuro",
      ...extras,
    };
  }
  if (temEscuro && !temClaro) {
    return {
      claro: { ...base },
      escuro: { ...base, ...escuro },
      padrao: "claro",
      ...extras,
    };
  }
  if (temClaro && temEscuro) {
    return {
      claro: { ...base, ...claro },
      escuro: { ...base, ...escuro },
      padrao: "claro",
      ...extras,
    };
  }
  return { claro: { ...base }, escuro: {}, padrao: "claro", ...extras };
}

// var(--x, reserva com parênteses) resolvido com balanceamento —
// color-mix(in srgb, var(--blue, #3399ff) 10%, transparent) não
// pode quebrar na primeira vírgula/parêntese.
export function resolverVars(
  valor: string,
  vars: Record<string, string>,
  profundidade = 0,
): string {
  if (profundidade > 8 || !valor.includes("var(")) return valor;
  let saida = "";
  let i = 0;
  while (i < valor.length) {
    const inicio = valor.indexOf("var(", i);
    if (inicio === -1) {
      saida += valor.slice(i);
      break;
    }
    saida += valor.slice(i, inicio);
    let nivel = 1;
    let j = inicio + 4;
    while (j < valor.length && nivel > 0) {
      if (valor[j] === "(") nivel++;
      else if (valor[j] === ")") nivel--;
      j++;
    }
    const dentro = valor.slice(inicio + 4, j - 1);
    const partes = dividirTopo(dentro);
    const nome = (partes[0] ?? "").trim();
    const reserva = partes.slice(1).join(", ").trim();
    const achado = vars[nome] ?? reserva;
    saida += resolverVars(achado, vars, profundidade + 1);
    i = j;
  }
  return saida;
}

export interface ElementoSimples {
  tag: string;
  classes: string[];
  id?: string;
  atributos?: Record<string, string>;
  pai?: ElementoSimples;
  // Irmão elemento imediatamente anterior (combinadores + e ~).
  anterior?: ElementoSimples;
  filhos?: ElementoSimples[];
  // Posição entre irmãos elemento (0-based) e total; idem por tag.
  indice?: number;
  totalIrmaos?: number;
  indiceTipo?: number;
  totalTipo?: number;
  vazio?: boolean;
}

function casaAtributo(corpo: string, el: ElementoSimples): boolean {
  const m = corpo.match(
    /^([\w-]+)(?:\s*([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?\s*([is])?$/i,
  );
  if (!m) return false;
  const nome = (m[1] ?? "").toLowerCase();
  const atual =
    nome === "id"
      ? el.id
      : nome === "class"
        ? el.classes.join(" ")
        : el.atributos?.[nome];
  if (atual === undefined) return false;
  const operador = m[2];
  if (!operador) return true;
  let esperado = m[3] ?? m[4] ?? m[5] ?? "";
  let valor = atual;
  if ((m[6] ?? "").toLowerCase() === "i") {
    esperado = esperado.toLowerCase();
    valor = valor.toLowerCase();
  }
  switch (operador) {
    case "=":
      return valor === esperado;
    case "~=":
      return valor.split(/\s+/).includes(esperado);
    case "|=":
      return valor === esperado || valor.startsWith(`${esperado}-`);
    case "^=":
      return esperado !== "" && valor.startsWith(esperado);
    case "$=":
      return esperado !== "" && valor.endsWith(esperado);
    case "*=":
      return esperado !== "" && valor.includes(esperado);
    default:
      return false;
  }
}

function nthCasa(formula: string, posicao: number): boolean {
  const limpa = formula.replace(/\s+/g, "").toLowerCase();
  if (limpa === "odd") return posicao % 2 === 1;
  if (limpa === "even") return posicao % 2 === 0;
  const m = limpa.match(/^([+-]?\d*)n([+-]\d+)?$/);
  if (!m) return posicao === Number(limpa);
  const a = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : Number(m[1]);
  const b = Number(m[2] ?? 0);
  if (a === 0) return posicao === b;
  const n = (posicao - b) / a;
  return Number.isInteger(n) && n >= 0;
}

const PSEUDO_DINAMICO = new Set([
  "hover",
  "focus",
  "focus-visible",
  "focus-within",
  "active",
  "visited",
  "target",
  "autofill",
  "placeholder-shown",
  "valid",
  "invalid",
  "user-valid",
  "user-invalid",
  "in-range",
  "out-of-range",
  "modal",
  "fullscreen",
  "playing",
  "paused",
  "seeking",
  "buffering",
  "stalled",
  "muted",
  "locked",
  "open",
]);

function casaPseudo(
  nome: string,
  argumento: string | undefined,
  el: ElementoSimples,
): boolean {
  const indice = el.indice ?? 0;
  const total = el.totalIrmaos ?? 1;
  const indiceTipo = el.indiceTipo ?? 0;
  const totalTipo = el.totalTipo ?? 1;
  switch (nome) {
    case "root":
      return el.tag === "html";
    case "empty":
      return el.vazio === true;
    case "first-child":
      return indice === 0;
    case "last-child":
      return indice === total - 1;
    case "only-child":
      return total === 1;
    case "first-of-type":
      return indiceTipo === 0;
    case "last-of-type":
      return indiceTipo === totalTipo - 1;
    case "only-of-type":
      return totalTipo === 1;
    case "nth-child":
      return nthCasa((argumento ?? "").split(/\s+of\s+/i)[0] ?? "", indice + 1);
    case "nth-last-child":
      return nthCasa(
        (argumento ?? "").split(/\s+of\s+/i)[0] ?? "",
        total - indice,
      );
    case "nth-of-type":
      return nthCasa(argumento ?? "", indiceTipo + 1);
    case "nth-last-of-type":
      return nthCasa(argumento ?? "", totalTipo - indiceTipo);
    case "not":
      return !dividirTopo(argumento ?? "").some((s) => casa(s, el));
    case "is":
    case "where":
    case "matches":
      return dividirTopo(argumento ?? "").some((s) => casa(s, el));
    case "has": {
      const descendentes: ElementoSimples[] = [];
      const andar = (e: ElementoSimples) => {
        for (const f of e.filhos ?? []) {
          descendentes.push(f);
          andar(f);
        }
      };
      andar(el);
      return dividirTopo(argumento ?? "").some((s) => {
        const limpo = s.replace(/^\s*>\s*/, "");
        const alvo = s.trim().startsWith(">")
          ? (el.filhos ?? [])
          : descendentes;
        return alvo.some((d) => casa(limpo, d));
      });
    }
    case "checked":
      return (
        el.atributos?.checked !== undefined ||
        el.atributos?.selected !== undefined
      );
    case "disabled":
      return el.atributos?.disabled !== undefined;
    case "enabled":
      return el.atributos?.disabled === undefined;
    case "required":
      return el.atributos?.required !== undefined;
    case "read-only":
      return el.atributos?.readonly !== undefined;
    case "link":
      return el.tag === "a" && el.atributos?.href !== undefined;
    case "any-link":
      return el.atributos?.href !== undefined;
    case "scope":
      return el.tag === "html";
    default:
      // Estado de interação não existe na captura base.
      if (PSEUDO_DINAMICO.has(nome)) return false;
      return false;
  }
}

// Um composto: tag.classe#id[attr]:pseudo sem combinador.
function casaSimples(seletor: string, el: ElementoSimples): boolean {
  let resto = seletor.trim();
  if (!resto) return false;
  // Pseudo-elemento não casa com o elemento (quem chama separa).
  if (/::[\w-]+/.test(resto)) return false;
  const tag = resto.match(/^(\*|[a-zA-Z][\w-]*)/);
  if (tag?.[1] && tag[1] !== "*" && el.tag !== tag[1].toLowerCase())
    return false;
  resto = resto.slice(tag?.[0].length ?? 0);
  while (resto.length) {
    const classe = resto.match(/^\.([\w-]+)/);
    if (classe?.[1]) {
      if (!el.classes.includes(classe[1])) return false;
      resto = resto.slice(classe[0].length);
      continue;
    }
    const id = resto.match(/^#([\w-]+)/);
    if (id?.[1]) {
      if (el.id !== id[1]) return false;
      resto = resto.slice(id[0].length);
      continue;
    }
    if (resto.startsWith("[")) {
      const fim = resto.indexOf("]");
      if (fim === -1) return false;
      if (!casaAtributo(resto.slice(1, fim), el)) return false;
      resto = resto.slice(fim + 1);
      continue;
    }
    const pseudo = resto.match(/^:([\w-]+)/);
    if (pseudo?.[1]) {
      resto = resto.slice(pseudo[0].length);
      let argumento: string | undefined;
      if (resto.startsWith("(")) {
        let nivel = 1;
        let j = 1;
        while (j < resto.length && nivel > 0) {
          if (resto[j] === "(") nivel++;
          else if (resto[j] === ")") nivel--;
          j++;
        }
        argumento = resto.slice(1, j - 1);
        resto = resto.slice(j);
      }
      if (!casaPseudo(pseudo[1].toLowerCase(), argumento, el)) return false;
      continue;
    }
    return false;
  }
  return true;
}

interface ParteSeletor {
  composto: string;
  combinador: " " | ">" | "+" | "~" | null; // relação com a parte anterior
}

function partesDoSeletor(seletor: string): ParteSeletor[] {
  const partes: ParteSeletor[] = [];
  let atual = "";
  let combinador: ParteSeletor["combinador"] = null;
  let parenteses = 0;
  let colchetes = 0;
  let aspas: string | null = null;
  const fechar = () => {
    if (atual.trim()) {
      partes.push({ composto: atual.trim(), combinador });
      atual = "";
      combinador = " ";
    }
  };
  for (let i = 0; i < seletor.length; i++) {
    const c = seletor[i] ?? "";
    if (aspas) {
      atual += c;
      if (c === aspas) aspas = null;
      continue;
    }
    if (c === '"' || c === "'") aspas = c;
    else if (c === "(") parenteses++;
    else if (c === ")") parenteses--;
    else if (c === "[") colchetes++;
    else if (c === "]") colchetes--;
    if (parenteses === 0 && colchetes === 0) {
      if (c === ">" || c === "+" || c === "~") {
        fechar();
        combinador = c;
        continue;
      }
      if (/\s/.test(c)) {
        fechar();
        continue;
      }
    }
    atual += c;
  }
  fechar();
  return partes;
}

export function casa(seletor: string, el: ElementoSimples): boolean {
  const partes = partesDoSeletor(seletor);
  const casarDe = (indice: number, elemento: ElementoSimples): boolean => {
    const parte = partes[indice];
    if (!parte || !casaSimples(parte.composto, elemento)) return false;
    if (indice === 0) return true;
    switch (parte.combinador) {
      case ">":
        return elemento.pai ? casarDe(indice - 1, elemento.pai) : false;
      case "+":
        return elemento.anterior
          ? casarDe(indice - 1, elemento.anterior)
          : false;
      case "~": {
        let irmao = elemento.anterior;
        while (irmao) {
          if (casarDe(indice - 1, irmao)) return true;
          irmao = irmao.anterior;
        }
        return false;
      }
      default: {
        let ancestral = elemento.pai;
        while (ancestral) {
          if (casarDe(indice - 1, ancestral)) return true;
          ancestral = ancestral.pai;
        }
        return false;
      }
    }
  };
  return partes.length > 0 && casarDe(partes.length - 1, el);
}

function especificidade(seletor: string): number {
  // :where() não conta; :is/:not/:has contam o argumento (aprox.).
  const semWhere = seletor.replace(/:where\([^)]*\)/g, "");
  const ids = (semWhere.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (semWhere.match(/\.[\w-]+/g) ?? []).length +
    (semWhere.match(/\[[^\]]+\]/g) ?? []).length +
    (semWhere.match(/:(?!:)[\w-]+/g) ?? []).length;
  const tags =
    (semWhere.match(/(^|[\s>+~])([a-zA-Z][\w-]*)/g) ?? []).length +
    (semWhere.match(/::[\w-]+/g) ?? []).length;
  return ids * 100 + classes * 10 + tags;
}

// --- @media avaliado no tamanho da tela ---

export interface Viewport {
  largura: number;
  altura: number;
  esquema?: "claro" | "escuro";
}

function medidaMedia(valor: string): number | null {
  const m = valor.trim().match(/^(-?[\d.]+)(px|em|rem)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === "em" || m[2] === "rem" ? n * 16 : n;
}

function condicaoMedia(condicao: string, viewport: Viewport): boolean {
  const limpa = condicao.trim().toLowerCase();
  const faixa = limpa.match(
    /^([\d.]+(?:px|em|rem)?)\s*(<=|<)\s*(width|height)\s*(<=|<)\s*([\d.]+(?:px|em|rem)?)$/,
  );
  if (faixa?.[3]) {
    const atual = faixa[3] === "width" ? viewport.largura : viewport.altura;
    const min = medidaMedia(faixa[1] ?? "") ?? 0;
    const max = medidaMedia(faixa[5] ?? "") ?? Infinity;
    const okMin = faixa[2] === "<=" ? atual >= min : atual > min;
    const okMax = faixa[4] === "<=" ? atual <= max : atual < max;
    return okMin && okMax;
  }
  const comparacao = limpa.match(
    /^(width|height)\s*(>=|<=|>|<|=)\s*([\d.]+(?:px|em|rem)?)$/,
  );
  if (comparacao?.[1]) {
    const atual =
      comparacao[1] === "width" ? viewport.largura : viewport.altura;
    const alvo = medidaMedia(comparacao[3] ?? "") ?? 0;
    switch (comparacao[2]) {
      case ">=":
        return atual >= alvo;
      case "<=":
        return atual <= alvo;
      case ">":
        return atual > alvo;
      case "<":
        return atual < alvo;
      default:
        return atual === alvo;
    }
  }
  const sep = limpa.indexOf(":");
  const nome = (sep === -1 ? limpa : limpa.slice(0, sep)).trim();
  const valor = sep === -1 ? "" : limpa.slice(sep + 1).trim();
  switch (nome) {
    case "min-width":
      return viewport.largura >= (medidaMedia(valor) ?? Infinity);
    case "max-width":
      return viewport.largura <= (medidaMedia(valor) ?? -Infinity);
    case "width":
      return viewport.largura === medidaMedia(valor);
    case "min-height":
      return viewport.altura >= (medidaMedia(valor) ?? Infinity);
    case "max-height":
      return viewport.altura <= (medidaMedia(valor) ?? -Infinity);
    case "height":
      return viewport.altura === medidaMedia(valor);
    case "orientation":
      return valor === "portrait"
        ? viewport.altura >= viewport.largura
        : viewport.largura > viewport.altura;
    case "prefers-color-scheme":
      return (
        (valor === "dark" ? "escuro" : "claro") ===
        (viewport.esquema ?? "claro")
      );
    case "prefers-reduced-motion":
      return valor === "no-preference";
    case "hover":
      return valor === "hover" || valor === "";
    case "pointer":
      return valor === "fine";
    case "display-mode":
      return valor === "browser";
    default:
      // Condição desconhecida não pode inventar layout: fora.
      return false;
  }
}

export function mediaCasa(
  media: string | undefined,
  viewport: Viewport | undefined,
): boolean {
  if (!media) return true;
  if (!viewport) return true; // sem tamanho, não filtra (compat)
  // Lista separada por vírgula é OU.
  return dividirTopo(media).some((consulta) => {
    let resto = consulta.trim().toLowerCase();
    let negar = false;
    if (resto.startsWith("not ")) {
      negar = true;
      resto = resto.slice(4).trim();
    }
    if (resto.startsWith("only ")) resto = resto.slice(5).trim();
    // Tipo de mídia antes do primeiro parêntese.
    const abre = resto.indexOf("(");
    const tipo = (abre === -1 ? resto : resto.slice(0, abre))
      .replace(/\band\b/g, "")
      .trim();
    if (tipo && tipo !== "screen" && tipo !== "all") return negar;
    const condicoes = [...resto.matchAll(/\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)]
      .map((m) => m[1] ?? "")
      .filter(Boolean);
    const resultado = condicoes.every((c) => condicaoMedia(c, viewport));
    return negar ? !resultado : resultado;
  });
}

// Propriedades que importam pro Figma (layout, cor, tipografia).
export const PROPRIEDADES = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "order",
  "align-items",
  "align-self",
  "justify-content",
  "justify-self",
  "place-items",
  "gap",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-column",
  "grid-row",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "aspect-ratio",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "margin-inline",
  "margin-inline-start",
  "margin-inline-end",
  "margin-block",
  "margin-block-start",
  "margin-block-end",
  "padding-inline",
  "padding-inline-start",
  "padding-inline-end",
  "padding-block",
  "padding-block-start",
  "padding-block-end",
  "grid-area",
  "color",
  "background-color",
  "background-image",
  "opacity",
  "visibility",
  "transform",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "text-decoration",
  "white-space",
  "border-radius",
  "border-width",
  "border-color",
  "border-style",
  "box-shadow",
  "overflow",
  "overflow-x",
  "overflow-y",
  "object-fit",
  "box-sizing",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "transition-property",
  "transition-duration",
  "transition-timing-function",
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "cursor",
];

const HERDADAS = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "white-space",
  "visibility",
  "fill",
  "stroke",
];

// Shorthand que o Figma precisa expandido: background/border/font
// escritos na forma curta são o comum em CSS puro (sem isso o card
// perde o fill e a borda na captura).
function expandir(prop: string, valor: string): [string, string][] {
  if (prop === "background") {
    // Camadas separadas por vírgula: gradiente/url é imagem, a
    // camada de cor pura (última, no CSS) é background-color.
    const camadas = dividirTopo(valor);
    const imagens = camadas.filter((c) => /gradient\(|url\(/.test(c));
    const cores = camadas.filter((c) => !/gradient\(|url\(/.test(c));
    const saida: [string, string][] = [];
    if (imagens.length) saida.push(["background-image", imagens.join(", ")]);
    const cor = cores
      .at(-1)
      ?.match(
        /#[0-9a-f]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\)|color-mix\([\s\S]+\)|[a-z]+/i,
      )?.[0];
    if (cor && cor !== "none" && cor !== "transparent")
      saida.push(["background-color", cor]);
    else if (cor === "transparent")
      saida.push(["background-color", "transparent"]);
    return saida;
  }
  if (prop === "border" || /^border-(top|right|bottom|left)$/.test(prop)) {
    if (valor === "0" || valor === "none" || valor === "0px")
      return [
        ["border-width", "0px"],
        ["border-style", "none"],
      ];
    const saida: [string, string][] = [];
    const largura = valor.match(/([\d.]+(?:px|rem|em)|thin|medium|thick)/);
    const estilo = valor.match(
      /\b(solid|dashed|dotted|double|groove|ridge|inset|outset)\b/,
    );
    if (largura?.[1]) saida.push(["border-width", largura[1]]);
    if (estilo?.[1]) saida.push(["border-style", estilo[1]]);
    const cor = valor
      .replace(largura?.[1] ?? "", "")
      .replace(estilo?.[1] ?? "", "")
      .trim();
    if (cor) saida.push(["border-color", cor]);
    return saida;
  }
  const logico = prop.match(/^(margin|padding)-(inline|block)(-start|-end)?$/);
  if (logico) {
    const [, base, eixo, ponta] = logico;
    const partes = dividirTopo(valor, " ").filter(Boolean);
    const inicio = partes[0] ?? "0";
    const fim = partes[1] ?? inicio;
    const lados = eixo === "inline" ? ["left", "right"] : ["top", "bottom"];
    if (ponta === "-start") return [[`${base}-${lados[0]}`, inicio]];
    if (ponta === "-end") return [[`${base}-${lados[1]}`, inicio]];
    return [
      [`${base}-${lados[0]}`, inicio],
      [`${base}-${lados[1]}`, fim],
    ];
  }
  if (prop === "inset") {
    const partes = valor.split(/\s+/);
    const [topo, direita = topo, baixo = topo, esquerda = direita] = partes;
    return [
      ["top", topo ?? "auto"],
      ["right", direita ?? "auto"],
      ["bottom", baixo ?? "auto"],
      ["left", esquerda ?? "auto"],
    ];
  }
  if (prop === "flex") {
    if (valor === "none")
      return [
        ["flex-grow", "0"],
        ["flex-shrink", "0"],
        ["flex-basis", "auto"],
      ];
    // flex: 0 0 min(340px, 85vw) — partir por espaço cru truncava
    // o basis no meio do min( e o card do carrossel perdia a largura.
    const partes = dividirTopo(valor, " ").filter(Boolean);
    const saida: [string, string][] = [];
    const numericos = partes.filter((parte) => /^-?[\d.]+$/.test(parte));
    const basis = partes.find((parte) => !/^-?[\d.]+$/.test(parte));
    if (numericos[0]) saida.push(["flex-grow", numericos[0]]);
    if (numericos[1]) saida.push(["flex-shrink", numericos[1]]);
    if (basis) saida.push(["flex-basis", basis]);
    else if (numericos.length === 1) saida.push(["flex-basis", "0%"]);
    return saida;
  }
  if (prop === "font" && valor !== "inherit") {
    const saida: [string, string][] = [];
    const tamanho = valor.match(
      /([\d.]+(?:px|rem|em|%))(?:\/([\d.]+(?:px|rem|em)?))?/,
    );
    if (tamanho?.[1]) {
      saida.push(["font-size", tamanho[1]]);
      if (tamanho[2]) saida.push(["line-height", tamanho[2]]);
      const familia = valor
        .slice(valor.indexOf(tamanho[0]) + tamanho[0].length)
        .trim();
      if (familia) saida.push(["font-family", familia]);
    }
    const peso = valor.match(/\b([1-9]00|bold|bolder|lighter)\b/);
    if (peso?.[1]) saida.push(["font-weight", peso[1]]);
    if (/\bitalic\b/.test(valor)) saida.push(["font-style", "italic"]);
    return saida;
  }
  return [[prop, valor]];
}

export interface OpcoesCascata {
  viewport?: Viewport;
  // Variáveis customizadas herdadas do pai (escopo local).
  varsPai?: Record<string, string>;
}

function regrasAplicaveis(
  el: ElementoSimples,
  regras: Regra[],
  opcoes: OpcoesCascata,
  pseudo?: "before" | "after",
): Regra[] {
  return regras
    .filter((r) => {
      if (!mediaCasa(r.media, opcoes.viewport)) return false;
      if (
        r.esquema &&
        opcoes.viewport?.esquema &&
        r.esquema !== opcoes.viewport.esquema
      )
        return false;
      const m = r.seletor.match(/::?(before|after)\s*$/i);
      if (pseudo) {
        if (!m || (m[1] ?? "").toLowerCase() !== pseudo) return false;
        const base = r.seletor.slice(0, m.index).trim() || "*";
        return casa(base, el);
      }
      if (m) return false;
      return casa(r.seletor, el);
    })
    .sort(prioridadeNormal);
}

// Variáveis customizadas do elemento: theme + escopo herdado +
// regras que casam + inline. É o que resolve var(--inicio) local.
export function variaveisDoElemento(
  el: ElementoSimples,
  regras: Regra[],
  varsTheme: Record<string, string>,
  inline: Estilos,
  opcoes: OpcoesCascata = {},
): Record<string, string> {
  const vars = { ...varsTheme, ...(opcoes.varsPai ?? {}) };
  for (const regra of regrasAplicaveis(el, regras, opcoes)) {
    for (const [prop, valor] of Object.entries(regra.declaracoes)) {
      if (prop.startsWith("--")) vars[prop] = valor;
    }
  }
  for (const [prop, valor] of Object.entries(inline)) {
    if (prop.startsWith("--"))
      vars[prop] = valor.replace(/!important\s*$/i, "").trim();
  }
  // Variável apontando pra outra resolve no uso; aqui só achata
  // referência simples pra quem lê o mapa direto.
  for (const [nome, valor] of Object.entries(vars)) {
    if (valor.includes("var(")) vars[nome] = resolverVars(valor, vars);
  }
  return vars;
}

export function computarEstilos(
  el: ElementoSimples,
  regras: Regra[],
  vars: Record<string, string>,
  inline: Estilos,
  paiEstilos: Estilos,
  opcoes: OpcoesCascata = {},
  pseudo?: "before" | "after",
): Estilos {
  const aplicaveis = regrasAplicaveis(el, regras, opcoes, pseudo);
  const estilos: Estilos = {};
  if (!pseudo) {
    for (const prop of HERDADAS) {
      if (paiEstilos[prop]) estilos[prop] = paiEstilos[prop];
    }
  } else {
    // Pseudo herda do elemento que o gera.
    for (const prop of HERDADAS) {
      if (paiEstilos[prop]) estilos[prop] = paiEstilos[prop];
    }
  }
  const aplicar = (
    declaracoes: Estilos,
    soImportantes: boolean,
    importantes?: Set<string>,
  ) => {
    for (const [prop, valorBruto] of Object.entries(declaracoes)) {
      if (prop.startsWith("--")) continue;
      const importante =
        importantes?.has(prop) ?? /!important\s*$/i.test(valorBruto);
      if (importante !== soImportantes) continue;
      const valor = valorBruto.replace(/!important\s*$/i, "").trim();
      for (const [p, v] of expandir(prop, resolverVars(valor, vars))) {
        if (PROPRIEDADES.includes(p) || (pseudo && p === "content"))
          estilos[p] = v.replace(/\s+/g, " ").trim();
      }
    }
  };
  for (const regra of aplicaveis)
    aplicar(regra.declaracoes, false, regra.importantes);
  // Classes utilitárias do Tailwind (quando o CSS gerado não veio na página).
  if (!pseudo) {
    for (const classe of el.classes) {
      const decl = interpretarTailwind(classe, vars);
      if (decl)
        for (const [prop, valor] of Object.entries(decl)) estilos[prop] = valor;
    }
  }
  if (!pseudo) aplicar(inline, false);
  // !important por último: regra importante vence inline normal;
  // inline importante vence tudo. Entre importantes, a layer
  // inverte (prioridadeImportante).
  for (const regra of [...aplicaveis].sort(prioridadeImportante))
    aplicar(regra.declaracoes, true, regra.importantes);
  if (!pseudo) aplicar(inline, true);
  // inherit/initial/unset não são valor de layout.
  for (const [prop, valor] of Object.entries(estilos)) {
    if (valor === "inherit" && paiEstilos[prop])
      estilos[prop] = paiEstilos[prop];
    else if (["initial", "unset", "revert"].includes(valor))
      delete estilos[prop];
  }
  return estilos;
}
// --- Tailwind: utilitárias mais comuns -> declarações ---

const CORES_PADRAO: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  transparent: "transparent",
  "slate-50": "#f8fafc",
  "slate-100": "#f1f5f9",
  "slate-500": "#64748b",
  "slate-900": "#0f172a",
  "gray-100": "#f3f4f6",
  "gray-500": "#6b7280",
  "gray-900": "#111827",
  "zinc-100": "#f4f4f5",
  "zinc-500": "#71717a",
  "zinc-900": "#18181b",
  "red-500": "#ef4444",
  "red-600": "#dc2626",
  "green-500": "#22c55e",
  "blue-500": "#3b82f6",
  "blue-600": "#2563eb",
  "amber-400": "#fbbf24",
  "amber-500": "#f59e0b",
};

function cor(nome: string, vars: Record<string, string>): string | null {
  return vars[`--color-${nome}`] ?? CORES_PADRAO[nome] ?? null;
}

function espaco(valor: string): string | null {
  if (valor === "px") return "1px";
  if (valor === "full") return "100%";
  if (valor === "auto") return "auto";
  if (valor === "0") return "0px";
  const fracao = valor.match(/^(\d+)\/(\d+)$/);
  if (fracao) return `${(Number(fracao[1]) / Number(fracao[2])) * 100}%`;
  const numero = Number(valor);
  if (!Number.isNaN(numero)) return `${numero * 4}px`;
  return null;
}

const TEXTO: Record<string, [string, string]> = {
  xs: ["12px", "16px"],
  sm: ["14px", "20px"],
  base: ["16px", "24px"],
  lg: ["18px", "28px"],
  xl: ["20px", "28px"],
  "2xl": ["24px", "32px"],
  "3xl": ["30px", "36px"],
  "4xl": ["36px", "40px"],
  "5xl": ["48px", "1"],
  "6xl": ["60px", "1"],
};

const PESO: Record<string, string> = {
  thin: "100",
  light: "300",
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  extrabold: "800",
};

const RAIO: Record<string, string> = {
  none: "0px",
  sm: "2px",
  "": "4px",
  md: "6px",
  lg: "8px",
  xl: "12px",
  "2xl": "16px",
  "3xl": "24px",
  full: "9999px",
};

export function interpretarTailwind(
  classe: string,
  vars: Record<string, string>,
): Estilos | null {
  // Variantes (hover:, md:, dark:) ficam fora da captura base.
  if (classe.includes(":")) return null;
  const arbitraria = classe.match(/^([\w-]+)-\[(.+)\]$/);
  const nome = arbitraria?.[1] ?? classe;
  const valorBruto = arbitraria?.[2]?.replace(/_/g, " ");

  const fixas: Record<string, Estilos> = {
    flex: { display: "flex" },
    "inline-flex": { display: "inline-flex" },
    grid: { display: "grid" },
    block: { display: "block" },
    "inline-block": { display: "inline-block" },
    hidden: { display: "none" },
    "flex-col": { "flex-direction": "column" },
    "flex-row": { "flex-direction": "row" },
    "flex-wrap": { "flex-wrap": "wrap" },
    "items-center": { "align-items": "center" },
    "items-start": { "align-items": "flex-start" },
    "items-end": { "align-items": "flex-end" },
    "items-stretch": { "align-items": "stretch" },
    "justify-center": { "justify-content": "center" },
    "justify-between": { "justify-content": "space-between" },
    "justify-start": { "justify-content": "flex-start" },
    "justify-end": { "justify-content": "flex-end" },
    "text-center": { "text-align": "center" },
    "text-left": { "text-align": "left" },
    "text-right": { "text-align": "right" },
    uppercase: { "text-transform": "uppercase" },
    lowercase: { "text-transform": "lowercase" },
    "overflow-hidden": { overflow: "hidden" },
    "overflow-auto": { overflow: "auto" },
    border: { "border-width": "1px", "border-style": "solid" },
    "w-full": { width: "100%" },
    "h-full": { height: "100%" },
    "min-h-screen": { "min-height": "100vh" },
  };
  const fixa = fixas[nome];
  if (fixa) return fixa;

  const m = nome.match(/^([a-z-]+)-(.+)$/);
  if (!m) return null;
  const prefixo = m[1] ?? "";
  const resto = m[2] ?? "";

  const espacamentos: Record<string, string[]> = {
    p: ["padding"],
    px: ["padding-left", "padding-right"],
    py: ["padding-top", "padding-bottom"],
    pt: ["padding-top"],
    pr: ["padding-right"],
    pb: ["padding-bottom"],
    pl: ["padding-left"],
    m: ["margin"],
    mx: ["margin-left", "margin-right"],
    my: ["margin-top", "margin-bottom"],
    mt: ["margin-top"],
    mr: ["margin-right"],
    mb: ["margin-bottom"],
    ml: ["margin-left"],
    gap: ["gap"],
    "gap-x": ["column-gap"],
    "gap-y": ["row-gap"],
    w: ["width"],
    h: ["height"],
    "min-w": ["min-width"],
    "max-w": ["max-width"],
    "min-h": ["min-height"],
    "max-h": ["max-height"],
  };
  const propriedades = espacamentos[prefixo];
  if (propriedades) {
    const medida = valorBruto ?? espaco(resto);
    if (!medida) return null;
    return Object.fromEntries(propriedades.map((prop) => [prop, medida]));
  }
  if (prefixo === "bg") {
    const c = valorBruto ?? cor(resto, vars);
    return c ? { "background-color": c } : null;
  }
  if (prefixo === "text") {
    const texto = TEXTO[resto];
    if (texto?.[0] && texto[1])
      return { "font-size": texto[0], "line-height": texto[1] };
    const c = valorBruto ?? cor(resto, vars);
    return c ? { color: c } : null;
  }
  const peso = PESO[resto];
  if (prefixo === "font" && peso) return { "font-weight": peso };
  if (prefixo === "rounded") {
    const r = valorBruto ?? RAIO[resto];
    return r ? { "border-radius": r } : null;
  }
  if (nome === "rounded") return { "border-radius": RAIO[""] ?? "0.25rem" };
  if (prefixo === "border") {
    const c = cor(resto, vars);
    if (c) return { "border-color": c };
    if (/^\d+$/.test(resto))
      return { "border-width": `${resto}px`, "border-style": "solid" };
    return null;
  }
  if (prefixo === "grid-cols" && /^\d+$/.test(resto)) {
    return { "grid-template-columns": `repeat(${resto}, minmax(0, 1fr))` };
  }
  if (prefixo === "opacity" && /^\d+$/.test(resto)) {
    return { opacity: String(Number(resto) / 100) };
  }
  if (prefixo === "leading") {
    const medida = espaco(resto);
    return medida ? { "line-height": medida } : null;
  }
  return null;
}
