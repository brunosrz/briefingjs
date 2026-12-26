import { create } from "zustand";
import { persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";

export type Idioma = "pt" | "en";
export type Aba = "editor" | "terminal" | "grafo" | "markdown" | "pdf" | "jogo";

export interface EstadoLab {
  idioma: Idioma;
  tema: "claro" | "escuro";
  aba: Aba;
  arquivo: string;
  codigos: Record<string, string>;
  saida: string;
  markdown: string;
  trajetoria: string;
  formulario: { nome: string; email: string; mensagem: string; assunto: string; aceita: boolean };
  ordenacao: "nome" | "stack" | "tipo";
  grafoNo: string | null;
  pdfPagina: number;
  pdfEscala: number;
  jogo: { recorde: number; melhorTempo: number; comidas: number; obstaculos: number; volume: number; mudo: boolean };
  set: (patch: Partial<EstadoLab>) => void;
}

export const useLab = create<EstadoLab>()(
  persist(
    immer((set) => ({
      idioma: "pt",
      tema: "escuro",
      aba: "editor",
      arquivo: "makefig",
      codigos: {},
      saida: "",
      markdown: "",
      trajetoria: "vectora",
      formulario: { nome: "", email: "", mensagem: "", assunto: "produto", aceita: false },
      ordenacao: "nome",
      grafoNo: null,
      pdfPagina: 1,
      pdfEscala: 1,
      jogo: { recorde: 3, melhorTempo: 0, comidas: 2, obstaculos: 2, volume: 0.5, mudo: false },
      set: (patch) => set((s) => Object.assign(s, patch)),
    })),
    { name: "brunosrz-lab-tanstack-v1" },
  ),
);
