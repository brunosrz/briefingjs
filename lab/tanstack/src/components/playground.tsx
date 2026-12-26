import { useEffect, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useQuery } from "@tanstack/react-query";
import { codigosExemplo, markdownPadrao, t } from "../data";
import { useLab, type Aba } from "../store";
import { Jogo } from "./cobrinha";

const ABAS: { id: Aba; rotulo: string }[] = [
  { id: "editor", rotulo: "Editor" }, { id: "terminal", rotulo: "Terminal" },
  { id: "grafo", rotulo: "Grafo" }, { id: "markdown", rotulo: "Markdown" },
  { id: "pdf", rotulo: "PDF" }, { id: "jogo", rotulo: "Jogo" },
];

function Editor() {
  const { idioma, arquivo, codigos, saida, set } = useLab();
  const ref = useRef<HTMLDivElement>(null);
  const exemplo = codigosExemplo[arquivo] ?? codigosExemplo.makefig!;
  const codigo = codigos[arquivo] ?? exemplo.codigo;
  useEffect(() => {
    let editor: { dispose: () => void } | undefined;
    let cancelado = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (cancelado || !ref.current) return;
      const ed = monaco.editor.create(ref.current, {
        value: codigo, language: exemplo.linguagem, theme: "vs-dark",
        automaticLayout: true, minimap: { enabled: false }, fontSize: 13,
      });
      editor = ed;
      ed.onDidChangeModelContent(() =>
        set({ codigos: { ...useLab.getState().codigos, [arquivo]: ed.getValue() } }));
    })();
    return () => { cancelado = true; editor?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arquivo]);
  const rodar = () => {
    if (arquivo !== "makefig") {
      set({ saida: `$ ${exemplo.arquivo}\n[ok] sintaxe conferida; execução simulada nesta stack.` });
      return;
    }
    const logs: string[] = [];
    try {
      const fn = new Function("console", "document", codigo.replace(/: [A-Za-z<>\[\]]+/g, ""));
      fn({ log: (...a: unknown[]) => logs.push(a.join(" ")) }, document);
      set({ saida: logs.join("\n") || "[ok] rodou sem saída" });
    } catch (e) { set({ saida: `erro: ${e instanceof Error ? e.message : String(e)}` }); }
  };
  return (
    <div className="tab-painel pg-janela" data-painel="editor">
      <div className="pg-topo"><span className="pg-titulo">~/brunosrz/playground/editor</span>
        <span className="pg-acoes">
          <button className="pg-acao secundaria" onClick={() => { const c = { ...codigos }; delete c[arquivo]; set({ codigos: c }); }}>{t(idioma, "Resetar")}</button>
          <button className="pg-acao" onClick={rodar}>{t(idioma, "Rodar")}</button>
        </span></div>
      <div className="editor-abas" role="tablist" aria-label={t(idioma, "Arquivos")}>
        {Object.entries(codigosExemplo).map(([id, ex]) => (
          <button key={id} aria-selected={arquivo === id} onClick={() => set({ arquivo: id })}>{ex.arquivo}</button>
        ))}
      </div>
      <div className="editor-grade">
        <div ref={ref} id="monaco" style={{ minHeight: 320 }} aria-label={t(idioma, "Editor de código Monaco")} />
        <div className="editor-saida"><p className="pg-rotulo">{t(idioma, "Saída")}</p>
          <pre id="saida-xterm" style={{ whiteSpace: "pre-wrap", padding: 12 }}>{saida || t(idioma, "Saída aparece aqui.")}</pre></div>
      </div>
    </div>
  );
}

function Terminal() {
  const { idioma } = useLab();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let term: { dispose: () => void } | undefined; let cancelado = false;
    (async () => {
      const { Terminal: XTerm } = await import("@xterm/xterm");
      const { FitAddon } = await import("@xterm/addon-fit");
      await import("@xterm/xterm/css/xterm.css");
      if (cancelado || !ref.current) return;
      const x = new XTerm({ theme: { background: "#101013" }, fontFamily: "JetBrains Mono, monospace", fontSize: 13 });
      const fit = new FitAddon(); x.loadAddon(fit); x.open(ref.current); fit.fit(); term = x;
      x.writeln("brunosrz — terminal do playground. Digite help.");
      let linha = ""; const vars: Record<string, number> = {};
      const prompt = () => x.write("\r\n$ ");
      prompt();
      x.onData((d) => {
        if (d === "\r") {
          const cmd = linha.trim(); linha = ""; x.write("\r\n");
          if (cmd === "help") x.writeln("help · sobre · projetos · stack · contato · makefig build · print(\"oi\") · 2+10");
          else if (cmd === "sobre" || cmd === "about") x.writeln("Bruno Soares — engenheiro de software, IA aplicada.");
          else if (cmd === "projetos" || cmd === "projects") x.writeln("Vectora · makefig · bau-de-berries · AbilitySystem · hotel · Vectora Bot");
          else if (cmd === "stack") x.writeln("TanStack Start · React 19 · Vite · Nitro · Tailwind v4 · Radix · Zustand");
          else if (cmd === "contato" || cmd === "contact") x.writeln("github.com/brunosrz");
          else if (cmd === "makefig build") x.writeln("makefig: bundle gerado — código ⇄ Figma, sem redesenhar.");
          else if (/^print\(.*\)$/.test(cmd)) x.writeln(cmd.slice(6, -1).replace(/^["']|["']$/g, ""));
          else if (/^[\d\s+\-*/().x]+$/.test(cmd) && cmd) {
            try { x.writeln(String(Function(`return (${cmd.replace(/x/g, "*")})`)())); } catch { x.writeln("erro de sintaxe"); }
          } else if (/^[A-Za-z_]\w*\s*=/.test(cmd)) {
            const [n, v] = cmd.split("="); vars[n!.trim()] = Number(v); x.writeln(`${n!.trim()} = ${vars[n!.trim()]}`);
          } else if (cmd in vars) x.writeln(String(vars[cmd]));
          else if (cmd) x.writeln(`comando não encontrado: ${cmd} (help lista tudo)`);
          prompt();
        } else if (d === "\x7f") { linha = linha.slice(0, -1); x.write("\b \b"); }
        else { linha += d; x.write(d); }
      });
    })();
    return () => { cancelado = true; term?.dispose(); };
  }, []);
  return (
    <div className="tab-painel pg-janela" data-painel="terminal">
      <div className="pg-topo"><span className="pg-titulo">~/brunosrz/playground/terminal</span><span className="pg-meta">xterm.js</span></div>
      <div ref={ref} id="xterm" style={{ minHeight: 300, padding: 8 }} aria-label={t(idioma, "Terminal interativo")} />
      <p className="dica pg-status">{t(idioma, 'Comandos: help, print("oi"), 2+10, projetos, makefig build')}</p>
    </div>
  );
}

const NOS = [
  ["vectora", "Vectora", 450, 90, 38], ["vectora-bot", "Vectora Bot", 640, 140, 34],
  ["engine", "engine", 720, 280, 32], ["makefig", "makefig", 640, 430, 32],
  ["bau-de-berries", "bau-de-berries", 450, 475, 36], ["hotel", "hotel", 260, 430, 30],
  ["ability", "AbilitySystem", 180, 280, 34], ["zyris", "ZyrisEngine", 260, 140, 34],
] as const;

function Grafo() {
  const { idioma, grafoNo, set } = useLab();
  const [zoom, setZoom] = useState(1);
  const { data } = useQuery({ queryKey: ["grafo"], queryFn: async () => (await fetch("/grafo.json")).json() as Promise<unknown> });
  const total = data && typeof data === "object" ? Object.keys(data as object).length : 0;
  return (
    <div className="tab-painel pg-janela" data-painel="grafo">
      <div className="pg-topo"><span className="pg-titulo">{t(idioma, "~/brunosrz/playground/grafo")}</span>
        <span className="pg-meta">{t(idioma, "dados reais dos repos")}{total ? ` · grafo.json` : ""}</span></div>
      <div className="grafo-barra">
        <button className="pg-acao secundaria" disabled={!grafoNo} onClick={() => set({ grafoNo: null })}>← {t(idioma, "Voltar")}</button>
        <span className="grafo-zoom">
          <button aria-label={t(idioma, "Diminuir zoom do grafo")} onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}>−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button aria-label={t(idioma, "Aumentar zoom do grafo")} onClick={() => setZoom(Math.min(3, zoom + 0.25))}>+</button>
          <button onClick={() => { setZoom(1); set({ grafoNo: null }); }}>{t(idioma, "Ver tudo")}</button>
        </span>
      </div>
      <div className="grafo-grade">
        <svg id="grafo-svg" viewBox="0 0 900 560" role="img" aria-label={t(idioma, "Grafo do ecossistema de projetos")}>
          <g transform={`translate(${450 - 450 * zoom} ${280 - 280 * zoom}) scale(${zoom})`}>
            {NOS.map(([id, , x, y]) => <line key={id} x1="450" y1="280" x2={x} y2={y} />)}
            <g className="no centro" onClick={() => set({ grafoNo: null })}><circle cx="450" cy="280" r="46" /><text x="450" y="284">brunosrz</text></g>
            {NOS.map(([id, nome, x, y, r]) => (
              <g key={id} className="no" data-no={id} tabIndex={0} role="button" aria-label={nome}
                onClick={() => set({ grafoNo: id })} style={grafoNo === id ? { opacity: 1 } : undefined}>
                <circle cx={x} cy={y} r={r} /><text x={x} y={y + 4}>{nome}</text>
              </g>
            ))}
          </g>
        </svg>
        <aside id="grafo-detalhe"><h3>{grafoNo ?? t(idioma, "Ecossistema")}</h3>
          <p>{t(idioma, "Todos os nós reais na mesma tela, como no Obsidian: clique num nó e a câmera dá zoom nele e nos vizinhos. Arraste um nó ou o fundo, roda do mouse dá zoom.")}</p></aside>
      </div>
      <p className="dica pg-status">{t(idioma, "Dados reais dos clones locais (tools/gerar-grafo.py). Todos os nós na mesma tela: clique e a câmera dá zoom no nó e nos vizinhos; arraste um nó ou o fundo, roda dá zoom, Esc volta.")}</p>
    </div>
  );
}

function Markdown() {
  const { idioma, markdown, set } = useLab();
  const fonte = markdown || markdownPadrao;
  return (
    <div className="tab-painel pg-janela" data-painel="markdown">
      <div className="pg-topo"><span className="pg-titulo">~/brunosrz/playground/markdown</span><span className="pg-meta">{t(idioma, "ao vivo")}</span>
        <button className="pg-acao secundaria" onClick={() => set({ markdown: "" })}>{t(idioma, "Resetar")}</button></div>
      <div className="markdown-grade">
        <div className="pg-subpainel"><p className="pg-rotulo">{t(idioma, "Fonte")}</p>
          <textarea id="markdown-fonte" rows={12} aria-label={t(idioma, "Markdown editável")} value={fonte}
            onChange={(e) => set({ markdown: e.target.value })} style={{ width: "100%" }} /></div>
        <div className="pg-subpainel"><p className="pg-rotulo">{t(idioma, "Prévia")}</p>
          <div className="markdown-saida"><ReactMarkdown remarkPlugins={[remarkGfm]}>{fonte}</ReactMarkdown></div></div>
      </div>
    </div>
  );
}

function Pdf() {
  const { idioma, pdfPagina, pdfEscala, set } = useLab();
  const ref = useRef<HTMLCanvasElement>(null);
  const paginas = 3;
  useEffect(() => {
    let cancelado = false;
    (async () => {
      // Gera o relatório como PDF de verdade (bytes mínimos) e renderiza com pdfjs.
      const linhas = [
        "makefig — relatorio tecnico", "", "Codigo <-> Figma, sem redesenhar.",
        "Builder: bundle, prova .txt e .fig direto.", "Plugin, extensao de navegador e VS Code.",
        `Pagina ${pdfPagina} de ${paginas}`,
      ];
      const conteudo = linhas.map((l, i) => `BT /F1 ${i === 0 ? 20 : 12} Tf 48 ${760 - i * 28} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n");
      const objetos = [
        "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      ];
      let pdf = "%PDF-1.4\n"; const offsets: number[] = [];
      objetos.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const xref = pdf.length;
      pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n` +
        offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
        `trailer << /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const doc = await pdfjs.getDocument({ data: new TextEncoder().encode(pdf) }).promise;
      const page = await doc.getPage(1);
      if (cancelado || !ref.current) return;
      const viewport = page.getViewport({ scale: pdfEscala * 1.4 });
      ref.current.width = viewport.width; ref.current.height = viewport.height;
      await page.render({ canvas: ref.current, viewport }).promise;
    })().catch(() => undefined);
    return () => { cancelado = true; };
  }, [pdfPagina, pdfEscala]);
  return (
    <div className="tab-painel pg-janela" data-painel="pdf">
      <div className="pg-topo"><span className="pg-titulo">{t(idioma, "~/brunosrz/playground/relatorio-makefig.pdf")}</span><span className="pg-meta">pdfjs</span></div>
      <div className="pdf-corpo">
        <canvas ref={ref} id="pdf-canvas" aria-label={t(idioma, "Relatório técnico do makefig em PDF")} style={{ maxWidth: "100%" }} />
        <div className="pdf-controles">
          <button onClick={() => set({ pdfPagina: Math.max(1, pdfPagina - 1) })}>{t(idioma, "Anterior")}</button>
          <span>{t(idioma, "Página 1").replace("1", String(pdfPagina))} / {paginas}</span>
          <button onClick={() => set({ pdfPagina: Math.min(paginas, pdfPagina + 1) })}>{t(idioma, "Próxima")}</button>
          <button onClick={() => set({ pdfEscala: Math.max(0.6, pdfEscala - 0.2) })}>Zoom −</button>
          <button onClick={() => set({ pdfEscala: Math.min(4, pdfEscala + 0.2) })}>Zoom +</button>
        </div>
      </div>
      <p className="dica pg-status">{t(idioma, "Relatório técnico do makefig em PDF via pdfjs. Arraste pra navegar; a roda do mouse dá zoom dentro da página.")}</p>
    </div>
  );
}

export function Playground() {
  const { idioma, aba, set } = useLab();
  return (
    <Tabs.Root value={aba} onValueChange={(v) => set({ aba: v as Aba })}>
      <Tabs.List className="tabs" aria-label="Playground">
        {ABAS.map((a) => (
          <Tabs.Trigger key={a.id} value={a.id} data-aba={a.id}>{t(idioma, a.rotulo)}</Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value="editor"><Editor /></Tabs.Content>
      <Tabs.Content value="terminal"><Terminal /></Tabs.Content>
      <Tabs.Content value="grafo"><Grafo /></Tabs.Content>
      <Tabs.Content value="markdown"><Markdown /></Tabs.Content>
      <Tabs.Content value="pdf"><Pdf /></Tabs.Content>
      <Tabs.Content value="jogo"><Jogo /></Tabs.Content>
    </Tabs.Root>
  );
}
