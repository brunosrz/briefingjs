import * as Tabs from "@radix-ui/react-tabs";
import type { HTMLAttributes } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { markdownPadrao, t } from "../data";
import { type Aba, useLab } from "../store";
import { Jogo } from "./cobrinha";
import { Editor } from "./editor";
import { Grafo } from "./grafo";
import { Pdf } from "./pdf";
import { Terminal } from "./terminal";

const ABAS: { id: Aba; rotulo: string }[] = [
  { id: "editor", rotulo: "Editor" },
  { id: "terminal", rotulo: "Terminal" },
  { id: "grafo", rotulo: "Grafo" },
  { id: "markdown", rotulo: "Markdown" },
  { id: "pdf", rotulo: "PDF" },
  { id: "jogo", rotulo: "Jogo" },
];

function Markdown(props: HTMLAttributes<HTMLDivElement>) {
  const { idioma, markdown, set } = useLab();
  const fonte = markdown[idioma] ?? markdownPadrao[idioma];
  return (
    <div className="tab-painel pg-janela" data-painel="markdown" {...props}>
      <div className="pg-topo">
        <span className="pg-titulo">~/brunosrz/playground/markdown</span>
        <span className="pg-meta">{t(idioma, "ao vivo")}</span>
        <button
          type="button"
          className="pg-acao secundaria"
          id="resetar-markdown"
          onClick={() => {
            const resto = { ...markdown };
            delete resto[idioma];
            set({ markdown: resto });
          }}
        >
          {t(idioma, "Resetar")}
        </button>
      </div>
      <div className="markdown-grade">
        <div className="pg-subpainel">
          <p className="pg-rotulo">{t(idioma, "Fonte")}</p>
          <textarea
            id="markdown-fonte"
            rows={12}
            aria-label={t(idioma, "Markdown editável")}
            value={fonte}
            onChange={(e) =>
              set({ markdown: { ...markdown, [idioma]: e.target.value } })
            }
            style={{ width: "100%" }}
          />
        </div>
        <div className="pg-subpainel">
          <p className="pg-rotulo">{t(idioma, "Prévia")}</p>
          <div className="markdown-saida" id="markdown-saida">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{fonte}</ReactMarkdown>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Playground() {
  const { idioma, aba, set } = useLab();
  return (
    <Tabs.Root value={aba} onValueChange={(v) => set({ aba: v as Aba })}>
      <Tabs.List className="tabs" aria-label="Playground">
        {ABAS.map((a) => (
          <Tabs.Trigger key={a.id} value={a.id} data-aba={a.id}>
            {t(idioma, a.rotulo)}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value="editor" asChild>
        <Editor />
      </Tabs.Content>
      <Tabs.Content value="terminal" asChild>
        <Terminal />
      </Tabs.Content>
      <Tabs.Content value="grafo" asChild>
        <Grafo />
      </Tabs.Content>
      <Tabs.Content value="markdown" asChild>
        <Markdown />
      </Tabs.Content>
      <Tabs.Content value="pdf" asChild>
        <Pdf />
      </Tabs.Content>
      <Tabs.Content value="jogo" asChild>
        <Jogo />
      </Tabs.Content>
    </Tabs.Root>
  );
}
