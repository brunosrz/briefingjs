#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { gerarFig } from "./fig-bundle.js";
import { build } from "./index.js";
import { gerarProva } from "./prova.js";
import { TAMANHOS_PADRAO } from "./types.js";

function ajuda(): void {
  console.log(`makefig — código → Figma

Uso:
  makefig build [pasta] [opções]

Opções:
  --rotas /,/sobre        rotas pra capturar (padrão: descobrir do projeto)
  --tamanhos 390x844,...  tamanhos das telas (padrão: mobile,tablet,laptop,widescreen)
  --saida arquivo.json    onde gravar o bundle (padrão: makefig-bundle.json)
  --prova arquivo.txt     prova de build em pseudocódigo (padrão: ao lado do bundle)
  --fig arquivo.fig       .fig direto do bundle (padrão: ao lado do bundle)
  --sem-navegador         força captura via fetch+parse
  --ajuda                 esta ajuda`);
}

async function main(): Promise<void> {
  const [comando, ...resto] = process.argv.slice(2);
  if (!comando || comando === "--ajuda" || comando === "-h") {
    ajuda();
    return;
  }
  if (comando !== "build") {
    console.error(`comando desconhecido: ${comando}`);
    ajuda();
    process.exitCode = 1;
    return;
  }

  let pasta = ".";
  let rotas: string[] | undefined;
  let tamanhos = TAMANHOS_PADRAO;
  let saida = "makefig-bundle.json";
  let prova: string | undefined;
  let fig: string | undefined;
  let semNavegador = false;

  const valor = (opcao: string, indice: number): string => {
    const v = resto[indice];
    if (v === undefined) throw new Error(`opção ${opcao} sem valor`);
    return v;
  };
  for (let i = 0; i < resto.length; i++) {
    const arg = resto[i] ?? "";
    if (arg === "--rotas")
      rotas = valor(arg, ++i)
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
    else if (arg === "--tamanhos") {
      tamanhos = valor(arg, ++i)
        .split(",")
        .map((t) => {
          const [largura, altura] = t.split("x").map(Number);
          if (!largura || !altura)
            throw new Error(`tamanho inválido: ${t} (esperado LARGURAxALTURA)`);
          return { nome: t, largura, altura };
        });
    } else if (arg === "--saida") saida = valor(arg, ++i);
    else if (arg === "--prova") prova = valor(arg, ++i);
    else if (arg === "--fig") fig = valor(arg, ++i);
    else if (arg === "--sem-navegador") semNavegador = true;
    else if (!arg.startsWith("-")) pasta = arg;
    else {
      console.error(`opção desconhecida: ${arg}`);
      process.exitCode = 1;
      return;
    }
  }

  const bundle = await build({
    pasta,
    ...(rotas ? { rotas } : {}),
    tamanhos,
    semNavegador,
  });
  writeFileSync(saida, `${JSON.stringify(bundle, null, 2)}\n`);
  const base = saida.replace(/\.json$/i, "");
  const caminhoProva = prova ?? `${base}.txt`;
  const caminhoFig = fig ?? `${base}.fig`;
  writeFileSync(caminhoProva, gerarProva(bundle));
  writeFileSync(caminhoFig, gerarFig(bundle));
  console.log(
    `makefig: ${bundle.projeto.nome} (${bundle.projeto.framework}) via ${bundle.captura} — ` +
      `${bundle.telas.length} telas, ${bundle.componentes.length} componentes, ` +
      `theme ${Object.keys(bundle.theme.claro).length} claras/${Object.keys(bundle.theme.escuro).length} escuras ` +
      `-> ${saida}, ${caminhoProva}, ${caminhoFig}`,
  );
  for (const aviso of bundle.avisos) console.warn(`aviso: ${aviso}`);
}

main().catch((erro) => {
  console.error(`makefig: ${String(erro)}`);
  process.exitCode = 1;
});
