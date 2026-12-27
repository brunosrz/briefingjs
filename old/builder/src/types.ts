// Modelo intermediário do briefing: o bundle que o builder gera e que
// o plugin importa. Nós, componentes, telas e theme — sem depender
// de framework nenhum.

export type Estilos = Record<string, string>;

export interface No {
  tag: string;
  id?: string;
  classes: string[];
  // display:none / hidden na captura: o nó existe (estado fechado de
  // dropdown, aba inativa) mas não está visível na tela.
  oculto?: boolean;
  texto?: string;
  estilos: Estilos;
  // Props de cor com o MESMO valor literal na captura claro e
  // escuro (ex.: fundo branco UA de textarea/input): cor constante,
  // não token — ligar em --surface escurecia o fundo no modo
  // escuro e o texto preto sumia. Preenchido na detecção de
  // componentes comparando ocorrências dos dois temas.
  coresConstantes?: string[];
  // Posição/tamanho reais, só quando a captura foi num navegador.
  retangulo?: { x: number; y: number; largura: number; altura: number };
  // Preenchido quando o nó é instância de um componente detectado.
  componente?: string;
  // Atributos data-* capturados (data-slot do shadcn etc.).
  atributos?: Record<string, string>;
  // Imagem capturada (img): bytes em base64 pra virar paint IMAGE
  // no .fig e <img> de verdade no plugin. Só formatos que o Figma
  // aceita (png/jpeg/gif/svg); webp/avif viram png na captura
  // quando há ffmpeg na máquina, senão ficam só no src.
  imagem?: {
    src: string;
    tipo: "png" | "jpeg" | "gif" | "svg";
    largura?: number;
    altura?: number;
    dados: string;
  };
  // Biblioteca reconhecida neste nó (shadcn/radix/lucide).
  biblioteca?: { nome: string; origem: "shadcn" | "radix" | "lucide" };
  filhos: No[];
}

export interface Componente {
  id: string;
  nome: string;
  // De onde o nome veio (data-component, classe semântica, heading,
  // seção ancestral, fallback descritivo...). Nome genérico de tag
  // (Li/Link/Div/Campo/Svg/H2) nunca é identidade — issue #4.
  nomeProveniencia?: string;
  ocorrencias: number;
  // Tema da tela de onde o modelo foi capturado. Sem isso o símbolo
  // era emitido assumindo o tema padrão e os paints do modelo
  // (capturado no outro tema) casavam com o token errado — título
  // branco no claro e preto no escuro (Figma real, 2026-12-26).
  temaModelo?: "claro" | "escuro";
  // Classes que variam entre ocorrências (ex.: badge amber) = variantes.
  variantes?: string[];
  modelo: No;
}

export interface Tela {
  rota: string;
  titulo: string;
  tamanho: { nome: string; largura: number; altura: number };
  raiz: No;
  // Eixos da captura multi-tema/idioma/estado: o tema vira modo
  // explícito do frame no .fig (variableModeBySetMap).
  tema?: string;
  idioma?: string;
  estado?: string;
}

export interface Theme {
  // Só variáveis do PROJETO. Variável de biblioteca (Tailwind
  // @layer theme/properties, --tw-*, Monaco...) não entra aqui:
  // varrer biblioteca como theme era a contaminação dos 1670
  // tokens do lab tanstack (issue #4).
  claro: Record<string, string>;
  escuro: Record<string, string>;
  // Esquema que o :root declara (dark-first = escuro).
  padrao?: "claro" | "escuro";
  // Evidência de origem por variável de projeto (ex.: ":root sem
  // layer no CSS capturado", "override sem layer sobre @layer theme").
  origens?: Record<string, string>;
  // Nomes das variáveis de biblioteca separadas na captura, com a
  // contagem batendo com a fonte; valores não vão pro bundle.
  bibliotecaVars?: string[];
}

export interface Projeto {
  pasta: string;
  nome: string;
  framework: "vite" | "next" | "astro" | "html";
  gerenciador: "bun" | "pnpm" | "yarn" | "npm" | null;
  scriptDev: string | null;
}

export interface ComponenteBiblioteca {
  nome: string;
  origem: "shadcn" | "radix" | "lucide";
  arquivo?: string;
  variantes?: string[];
  tamanhos?: string[];
  usos: {
    arquivo: string;
    variante?: string;
    tamanho?: string;
    parte?: string;
  }[];
}

// Dados crus pro relatório de análise (a "Visão geral"): meta
// social, peso dos recursos e estatísticas do CSS capturado.
export interface AnaliseCaptura {
  meta: Record<string, string>;
  recursos: { nome: string; tipo: string; bytes: number }[];
  css: {
    folhas: number;
    regras: number;
    regrasHover: number;
    reduzMovimento: boolean;
    breakpoints: number[];
    animacoes: string[];
  };
}

export interface Bundle {
  versao: 1;
  geradoEm: string;
  projeto: Projeto;
  captura: "navegador" | "fetch";
  // Qual navegador renderizou, quando captura é "navegador".
  navegador?: "playwright" | "cdp";
  theme: Theme;
  componentes: Componente[];
  biblioteca: ComponenteBiblioteca[];
  telas: Tela[];
  analise?: AnaliseCaptura;
  avisos: string[];
}

export interface OpcoesBuild {
  pasta: string;
  rotas?: string[];
  tamanhos?: { nome: string; largura: number; altura: number }[];
  semNavegador?: boolean;
  // Prova: sem navegador renderizando, falha — nada de cair pra
  // fetch em silêncio e validar geometria estimada como se fosse real.
  exigirNavegador?: boolean;
  saida?: string;
}

// Bruno's frame pattern: mobile 420×840 (18:9), tablet, wide.
export const TAMANHOS_PADRAO = [
  { nome: "mobile", largura: 420, altura: 840 },
  { nome: "tablet", largura: 768, altura: 1024 },
  { nome: "wide", largura: 1366, altura: 768 },
];
