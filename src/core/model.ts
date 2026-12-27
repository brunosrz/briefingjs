// Modelo intermediário do briefingjs: o bundle que a captura gera e
// que a emissão consome. Os nomes de campo são o formato serializado
// do bundle (JSON versionado); os identificadores do código são em
// inglês.

export type StyleMap = Record<string, string>;

export interface CaptureNode {
  tag: string;
  id?: string;
  classes: string[];
  // display:none / hidden na captura: o nó existe (estado fechado)
  // mas não está visível na tela.
  oculto?: boolean;
  texto?: string;
  estilos: StyleMap;
  // Props de cor com o mesmo valor literal nos dois temas: cor
  // constante, não token de theme.
  coresConstantes?: string[];
  retangulo?: { x: number; y: number; largura: number; altura: number };
  componente?: string;
  atributos?: Record<string, string>;
  imagem?: {
    src: string;
    tipo: "png" | "jpeg" | "gif" | "svg";
    largura?: number;
    altura?: number;
    dados: string;
  };
  biblioteca?: { nome: string; origem: "shadcn" | "radix" | "lucide" };
  filhos: CaptureNode[];
}

export interface ComponentModel {
  id: string;
  nome: string;
  nomeProveniencia?: string;
  ocorrencias: number;
  temaModelo?: "claro" | "escuro";
  variantes?: string[];
  modelo: CaptureNode;
}

export interface Screen {
  rota: string;
  titulo: string;
  tamanho: { nome: string; largura: number; altura: number };
  raiz: CaptureNode;
  tema?: string;
  idioma?: string;
  estado?: string;
}

export interface ThemeTokens {
  claro: Record<string, string>;
  escuro: Record<string, string>;
  padrao?: "claro" | "escuro";
  origens?: Record<string, string>;
  bibliotecaVars?: string[];
}

export interface ProjectInfo {
  pasta: string;
  nome: string;
  framework: "vite" | "next" | "astro" | "html";
  gerenciador: "bun" | "pnpm" | "yarn" | "npm" | null;
  scriptDev: string | null;
}

export interface LibraryComponent {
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

export interface CaptureAnalysis {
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

export interface CaptureBundle {
  versao: 1;
  geradoEm: string;
  projeto: ProjectInfo;
  captura: "navegador" | "fetch";
  navegador?: "playwright" | "cdp";
  theme: ThemeTokens;
  componentes: ComponentModel[];
  biblioteca: LibraryComponent[];
  telas: Screen[];
  analise?: CaptureAnalysis;
  avisos: string[];
}

export interface BuildOptions {
  pasta: string;
  rotas?: string[];
  tamanhos?: { nome: string; largura: number; altura: number }[];
  semNavegador?: boolean;
  exigirNavegador?: boolean;
  saida?: string;
}

// Padrão de frames do Bruno: mobile 420×840 (18:9), tablet, wide.
export const DEFAULT_SIZES = [
  { nome: "mobile", largura: 420, altura: 840 },
  { nome: "tablet", largura: 768, altura: 1024 },
  { nome: "wide", largura: 1366, altura: 768 },
];
