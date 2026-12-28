import { create } from "zustand";
import { persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";

// Valor JSON persistível, recursivo: é o que pode morar no
// localStorage e nas variáveis salvas do programa do terminal.
// Estado vindo de fora entra como unknown e só vira domínio
// depois dos guards abaixo, sem cast cru.
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isJsonValue(value: unknown, maxDepth = 20): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (maxDepth <= 0) return false;
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item, maxDepth - 1));
  }
  if (isJsonObject(value)) {
    return Object.values(value).every((item) =>
      isJsonValue(item, maxDepth - 1),
    );
  }
  return false;
}

export type Idioma = "pt" | "en";

// `?lang=en` na URL vence o estado salvo, igual ao labs/html;
// `?lang=pt`/`pt-BR` força português. Sem query válida, vale o
// salvo e o padrão continua pt-BR.
export function idiomaDaUrl(
  search: string = typeof window === "undefined" ? "" : window.location.search,
): Idioma | null {
  const lang = new URLSearchParams(search).get("lang")?.toLowerCase();
  if (lang === "en" || lang?.startsWith("en-")) return "en";
  if (lang === "pt" || lang?.startsWith("pt-")) return "pt";
  return null;
}

export type Aba = "editor" | "terminal" | "grafo" | "markdown" | "pdf" | "jogo";

function isAba(value: JsonValue | undefined): value is Aba {
  return (
    value === "editor" ||
    value === "terminal" ||
    value === "grafo" ||
    value === "markdown" ||
    value === "pdf" ||
    value === "jogo"
  );
}

export interface Celula {
  x: number;
  y: number;
}

// Partida da Cobrinha salva, como o save_player.cfg do original e
// igual ao labs/html: recarregar volta pra partida pausada.
export interface PartidaSalva {
  cobra: Celula[];
  dir: Celula;
  comidas: Celula[];
  obstaculos: Celula[];
  tempo: number;
}

export interface EstadoJogo {
  recorde: number;
  melhorTempo: number;
  musica: number;
  mudo: boolean;
  volume: number;
  comidas: number;
  obstaculos: number;
  partida: PartidaSalva | null;
}

// PDF: página + câmera (zoom dentro do viewport fixo e pan);
// x/y null = página centrada/no topo, como ao abrir. Igual ao
// estado.pdf do labs/html.
export interface EstadoPdf {
  pagina: number;
  escala: number;
  x: number | null;
  y: number | null;
}

// Grafo Obsidian: nó selecionado, foco da câmera e vista
// (zoom/pan), igual ao estado.grafo* do labs/html.
export interface VistaGrafo {
  k: number;
  x: number;
  y: number;
}

// Editor/terminal iguais ao labs/html: código editado por arquivo
// e por idioma, saída da última execução e terminal inteiro
// (histórico, transcrição, rascunho, programa, input pendente)
// sobrevivem ao reload.
export type CodigosSalvos = Record<string, Partial<Record<Idioma, string>>>;

export interface EstadoSaida {
  texto: string;
  erro: boolean;
}

export interface EntradaTranscricao {
  t: "cmd" | "out";
  v: string;
}

export interface EstadoTerminal {
  historico: string[];
  transcricao: EntradaTranscricao[] | null;
  rascunho: string;
  programa: {
    variaveis: Record<string, JsonValue>;
    constantes: string[];
    funcoes: Record<string, string>;
  };
  aguardandoInput: { pergunta: string; resto: string } | null;
}

export interface EstadoLab {
  idioma: Idioma;
  tema: "claro" | "escuro";
  aba: Aba;
  arquivo: string;
  codigos: CodigosSalvos;
  saida: EstadoSaida | null;
  terminal: EstadoTerminal;
  // Só quando editado, por idioma — igual ao lab html.
  markdown: Partial<Record<Idioma, string>>;
  trajetoria: string;
  formulario: {
    nome: string;
    email: string;
    whatsapp: string;
    mensagem: string;
  };
  ordenacao: "nome" | "stack" | "tipo" | null;
  grafoNo: string | null;
  grafoFoco: string | null;
  grafoVista: VistaGrafo;
  grafoCameraVersao: number;
  pdf: EstadoPdf;
  jogo: EstadoJogo;
  set: (patch: Partial<EstadoLab>) => void;
}

const jogoPadrao = (): EstadoJogo => ({
  recorde: 3,
  melhorTempo: 0,
  musica: 0,
  mudo: false,
  volume: 0.5,
  comidas: 2,
  obstaculos: 2,
  partida: null,
});

// Mesma sanitização do estado do labs/html: valor salvo fora da
// faixa ou partida quebrada não entra; cada visita avança pra
// próxima música, como no jogo.gd dele.
function sanitizarJogo(bruto: unknown): EstadoJogo {
  const jogo = jogoPadrao();
  if (!isJsonObject(bruto)) return jogo;
  const salvo = bruto;
  const recorde = Math.trunc(Number(salvo.recorde));
  // Recorde antigo era em pontos (10 por mordida); o da Cobrinha
  // é o tamanho dela. Valor grande demais cai pra conversão.
  if (Number.isFinite(recorde) && recorde > 0) {
    jogo.recorde = Math.min(
      recorde > 324 ? Math.floor(recorde / 10) + 3 : recorde,
      324,
    );
  }
  const melhorTempo = Number(salvo.melhorTempo);
  if (Number.isFinite(melhorTempo) && melhorTempo > 0) {
    jogo.melhorTempo = Math.min(melhorTempo, 86400);
  }
  const musica = Math.trunc(Number(salvo.musica));
  jogo.musica = Number.isFinite(musica) ? (Math.abs(musica) + 1) % 3 : 0;
  jogo.mudo = salvo.mudo === true;
  const volume = Number(salvo.volume);
  if (Number.isFinite(volume)) {
    jogo.volume = Math.min(1, Math.max(0, volume));
  }
  const quantidade = (
    valor: JsonValue | undefined,
    min: number,
    max: number,
    padrao: number,
  ) => {
    const numero = Math.trunc(Number(valor));
    return Number.isFinite(numero)
      ? Math.min(max, Math.max(min, numero))
      : padrao;
  };
  jogo.comidas = quantidade(salvo.comidas, 1, 8, 2);
  jogo.obstaculos = quantidade(salvo.obstaculos, 0, 12, 2);
  const partida = isJsonObject(salvo.partida) ? salvo.partida : null;
  const parseCells = (
    lista: JsonValue | undefined,
    min: number,
    max: number,
  ): Celula[] | null => {
    if (!Array.isArray(lista) || lista.length < min || lista.length > max) {
      return null;
    }
    const cells: Celula[] = [];
    for (const cell of lista) {
      if (!isJsonObject(cell)) return null;
      const { x, y } = cell;
      if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 0 ||
        x >= 18 ||
        y < 0 ||
        y >= 18
      ) {
        return null;
      }
      cells.push({ x, y });
    }
    return cells;
  };
  const cobra = parseCells(partida?.cobra, 3, 324);
  const comidas = parseCells(partida?.comidas, 1, 8);
  const obstaculos = parseCells(partida?.obstaculos, 0, 12);
  const dir = partida?.dir;
  if (
    partida &&
    cobra &&
    comidas &&
    obstaculos &&
    isJsonObject(dir) &&
    typeof dir.x === "number" &&
    typeof dir.y === "number" &&
    [-1, 0, 1].includes(dir.x) &&
    [-1, 0, 1].includes(dir.y) &&
    Math.abs(dir.x) + Math.abs(dir.y) === 1
  ) {
    const tempo = Number(partida.tempo);
    jogo.partida = {
      cobra,
      dir: { x: dir.x, y: dir.y },
      comidas,
      obstaculos,
      tempo: Number.isFinite(tempo) ? Math.min(Math.max(tempo, 0), 86400) : 0,
    };
  }
  return jogo;
}

// Mesma sanitização do estado.pdf do labs/html, migrando o
// formato antigo deste lab (pdfPagina/pdfEscala soltos).
function sanitizarPdf(
  bruto: unknown,
  legado: { pdfPagina?: JsonValue; pdfEscala?: JsonValue },
): EstadoPdf {
  const pdf: EstadoPdf = { pagina: 1, escala: 1, x: null, y: null };
  const salvo: Partial<Record<keyof EstadoPdf, JsonValue>> = isJsonObject(bruto)
    ? bruto
    : { pagina: legado.pdfPagina, escala: legado.pdfEscala };
  const pagina = Math.trunc(Number(salvo.pagina));
  if (Number.isFinite(pagina) && pagina >= 1) {
    pdf.pagina = Math.min(pagina, 999);
  }
  const escala = Number(salvo.escala);
  if (Number.isFinite(escala)) {
    pdf.escala = Math.min(4, Math.max(0.6, escala));
  }
  for (const eixo of ["x", "y"] as const) {
    const valor = salvo[eixo];
    if (typeof valor === "number" && Number.isFinite(valor)) {
      pdf[eixo] = Math.min(6000, Math.max(-6000, valor));
    }
  }
  return pdf;
}

function sanitizarVistaGrafo(salvo: JsonObject): VistaGrafo {
  const vista: VistaGrafo = { k: 1, x: 0, y: 0 };
  if (salvo.grafoCameraVersao !== 2) return vista;
  const bruto = salvo.grafoVista;
  if (!isJsonObject(bruto)) return vista;
  const k = Number(bruto.k);
  const x = Number(bruto.x);
  const y = Number(bruto.y);
  if (Number.isFinite(k) && k > 0) vista.k = Math.min(8, Math.max(0.16, k));
  if (Number.isFinite(x)) vista.x = Math.min(6000, Math.max(-6000, x));
  if (Number.isFinite(y)) vista.y = Math.min(6000, Math.max(-6000, y));
  return vista;
}

const terminalPadrao = (): EstadoTerminal => ({
  historico: [],
  transcricao: null,
  rascunho: "",
  programa: { variaveis: {}, constantes: [], funcoes: {} },
  aguardandoInput: null,
});

const ARQUIVOS = ["briefingjs", "vectora", "imagens", "healthcheck", "ability"];
const textoSalvo = (v: JsonValue | undefined, max: number): string | null =>
  typeof v === "string" ? v.slice(0, max) : null;

// Mesma sanitização do labs/html, migrando o formato antigo deste
// lab (codigos como string solta e saida como string).
function sanitizarCodigos(bruto: unknown): CodigosSalvos {
  const codigos: CodigosSalvos = {};
  if (!isJsonObject(bruto)) return codigos;
  const salvo = bruto;
  for (const arquivo of ARQUIVOS) {
    const porIdioma =
      salvo[arquivo] ??
      (arquivo === "briefingjs" ? salvo.briefingjs : undefined);
    if (typeof porIdioma === "string") {
      const codigo = textoSalvo(porIdioma, 60000);
      if (codigo !== null) codigos[arquivo] = { pt: codigo };
      continue;
    }
    if (!isJsonObject(porIdioma)) continue;
    const limpo: Partial<Record<Idioma, string>> = {};
    for (const lang of ["pt", "en"] as const) {
      const codigo = textoSalvo(porIdioma[lang], 60000);
      if (codigo !== null) limpo[lang] = codigo;
    }
    if (Object.keys(limpo).length) codigos[arquivo] = limpo;
  }
  return codigos;
}

function sanitizarSaida(bruto: unknown): EstadoSaida | null {
  if (typeof bruto === "string" && bruto) {
    return { texto: bruto.slice(0, 20000), erro: false };
  }
  if (!isJsonObject(bruto)) return null;
  const texto = textoSalvo(bruto.texto, 20000);
  if (texto === null) return null;
  return { texto, erro: bruto.erro === true };
}

function sanitizarTerminal(bruto: unknown): EstadoTerminal {
  const terminal = terminalPadrao();
  if (!isJsonObject(bruto)) return terminal;
  const t = bruto;
  if (Array.isArray(t.historico)) {
    terminal.historico = t.historico
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.slice(0, 1000))
      .slice(-100);
  }
  if (Array.isArray(t.transcricao)) {
    terminal.transcricao = t.transcricao
      .flatMap((entry): EntradaTranscricao[] => {
        if (!isJsonObject(entry)) return [];
        const { t: entryType, v: entryValue } = entry;
        if (
          (entryType !== "cmd" && entryType !== "out") ||
          typeof entryValue !== "string"
        ) {
          return [];
        }
        return [{ t: entryType, v: entryValue.slice(0, 6000) }];
      })
      .slice(-300);
  }
  terminal.rascunho = textoSalvo(t.rascunho, 1000) ?? "";
  if (isJsonObject(t.programa)) {
    const p = t.programa;
    const nomeValido = (n: string) => /^[A-Za-z_$][\w$]*$/.test(n);
    if (isJsonObject(p.variaveis)) {
      for (const [nome, valor] of Object.entries(p.variaveis).slice(0, 50)) {
        if (!nomeValido(nome) || !isJsonValue(valor)) continue;
        try {
          if (JSON.stringify(valor).length <= 4000) {
            terminal.programa.variaveis[nome] = valor;
          }
        } catch {
          /* valor não serializável: fora */
        }
      }
    }
    if (Array.isArray(p.constantes)) {
      terminal.programa.constantes = p.constantes
        .filter((n): n is string => typeof n === "string" && nomeValido(n))
        .slice(0, 50);
    }
    if (isJsonObject(p.funcoes)) {
      for (const [nome, fonte] of Object.entries(p.funcoes).slice(0, 20)) {
        const texto = textoSalvo(fonte, 2000);
        if (nomeValido(nome) && texto !== null) {
          terminal.programa.funcoes[nome] = texto;
        }
      }
    }
  }
  if (isJsonObject(t.aguardandoInput)) {
    const brutoInput = t.aguardandoInput;
    const pergunta = textoSalvo(brutoInput.pergunta, 500);
    const resto = textoSalvo(brutoInput.resto, 2000);
    if (pergunta !== null && resto !== null) {
      terminal.aguardandoInput = { pergunta, resto };
    }
  }
  return terminal;
}

export const useLab = create<EstadoLab>()(
  persist(
    immer((set) => ({
      // SSR e primeiro render do cliente idênticos (pt): ler
      // ?lang= da window aqui divergia todo texto na hidratação
      // (React #418). URL/persist entram pós-mount (skipHydration
      // + rehydrate na raiz), com idiomaDaUrl vencendo no merge.
      idioma: "pt",
      tema: "escuro",
      aba: "editor",
      arquivo: "briefingjs",
      codigos: {},
      saida: null,
      terminal: terminalPadrao(),
      markdown: {},
      trajetoria: "vectora",
      formulario: { nome: "", email: "", whatsapp: "", mensagem: "" },
      ordenacao: null,
      grafoNo: null,
      grafoFoco: null,
      grafoVista: { k: 1, x: 0, y: 0 },
      grafoCameraVersao: 0,
      pdf: { pagina: 1, escala: 1, x: null, y: null },
      jogo: jogoPadrao(),
      set: (patch) => set((s) => Object.assign(s, patch)),
    })),
    {
      name: "brunosrz-lab-tanstack-v1",
      skipHydration: true,
      // Estado salvo antigo (sem musica/partida) migra sem perder
      // recorde/opções; o resto mantém o merge raso de antes.
      merge: (persistido, atual) => {
        // Campo a campo com guard: o salvo é JSON qualquer até
        // provar o contrário; chave desconhecida não entra.
        const salvo: JsonObject = isJsonObject(persistido) ? persistido : {};
        const formularioSalvo: JsonObject = isJsonObject(salvo.formulario)
          ? salvo.formulario
          : {};
        const formText = (key: string): string => {
          const value = formularioSalvo[key];
          return typeof value === "string" ? value : "";
        };
        const savedText = (key: string, fallback: string): string => {
          const value = salvo[key];
          return typeof value === "string" ? value : fallback;
        };
        return {
          idioma:
            idiomaDaUrl() ??
            (salvo.idioma === "en" || salvo.idioma === "pt"
              ? salvo.idioma
              : atual.idioma),
          tema:
            salvo.tema === "claro" || salvo.tema === "escuro"
              ? salvo.tema
              : atual.tema,
          aba: isAba(salvo.aba) ? salvo.aba : atual.aba,
          arquivo:
            savedText("arquivo", atual.arquivo) === "briefingjs"
              ? "briefingjs"
              : savedText("arquivo", atual.arquivo),
          // Salvo antigo era string única: migra pra pt sem perder.
          markdown: isJsonObject(salvo.markdown)
            ? {
                ...(typeof salvo.markdown.pt === "string"
                  ? { pt: salvo.markdown.pt }
                  : {}),
                ...(typeof salvo.markdown.en === "string"
                  ? { en: salvo.markdown.en }
                  : {}),
              }
            : typeof salvo.markdown === "string" && salvo.markdown
              ? { pt: salvo.markdown }
              : atual.markdown,
          trajetoria:
            savedText("trajetoria", atual.trajetoria) === "briefingjs"
              ? "briefingjs"
              : savedText("trajetoria", atual.trajetoria),
          ordenacao:
            salvo.ordenacao === "nome" ||
            salvo.ordenacao === "stack" ||
            salvo.ordenacao === "tipo" ||
            salvo.ordenacao === null
              ? salvo.ordenacao
              : atual.ordenacao,
          formulario: {
            nome: formText("nome"),
            email: formText("email"),
            whatsapp: formText("whatsapp"),
            mensagem: formText("mensagem"),
          },
          grafoNo:
            typeof salvo.grafoNo === "string"
              ? salvo.grafoNo.slice(0, 160)
              : null,
          grafoFoco:
            salvo.grafoCameraVersao === 2 && typeof salvo.grafoFoco === "string"
              ? salvo.grafoFoco.slice(0, 160)
              : null,
          grafoVista: sanitizarVistaGrafo(salvo),
          grafoCameraVersao: salvo.grafoCameraVersao === 2 ? 2 : 0,
          codigos: sanitizarCodigos(salvo.codigos),
          saida: sanitizarSaida(salvo.saida),
          terminal: sanitizarTerminal(salvo.terminal),
          pdf: sanitizarPdf(salvo.pdf, {
            pdfPagina: salvo.pdfPagina,
            pdfEscala: salvo.pdfEscala,
          }),
          jogo: sanitizarJogo(salvo.jogo),
          set: atual.set,
        };
      },
    },
  ),
);
