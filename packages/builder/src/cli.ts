#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { build } from "./index.js";
import { TAMANHOS_PADRAO } from "./types.js";

function ajuda(): void {
  console.log(`makefig — código → Figma

Uso:
  makefig build [pasta] [opções]

Opções:
  --rotas /,/sobre        rotas pra capturar (padrão: descobrir do projeto)
  --tamanhos 390x844,...  tamanhos das telas (padrão: mobile,tablet,laptop,widescreen)
  --saida arquivo.json    onde gravar o bundle (padrão: makefig-bundle.json)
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
  let semNavegador = false;

  for (let i = 0; i < resto.length; i++) {
    const arg = resto[i];
    if (arg === "--rotas") rotas = resto[++i].split(",").map((r) => r.trim());
    else if (arg === "--tamanhos") {
      tamanhos = resto[++i].split(",").map((t) => {
        const [largura, altura] = t.split("x").map(Number);
        return { nome: t, largura, altura };
      });
    } else if (arg === "--saida") saida = resto[++i];
    else if (arg === "--sem-navegador") semNavegador = true;
    else if (!arg.startsWith("-")) pasta = arg;
    else {
      console.error(`opção desconhecida: ${arg}`);
      process.exitCode = 1;
      return;
    }
  }

  const bundle = await build({ pasta, rotas, tamanhos, semNavegador });
  writeFileSync(saida, `${JSON.stringify(bundle, null, 2)}\n`);
  console.log(
    `makefig: ${bundle.projeto.nome} (${bundle.projeto.framework}) via ${bundle.captura} — ` +
      `${bundle.telas.length} telas, ${bundle.componentes.length} componentes, ` +
      `${Object.keys(bundle.theme.claro).length} variáveis de theme -> ${saida}`,
  );
  for (const aviso of bundle.avisos) console.warn(`aviso: ${aviso}`);
}

main().catch((erro) => {
  console.error(`makefig: ${String(erro)}`);
  process.exitCode = 1;
});
