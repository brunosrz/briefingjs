import { resolve } from "node:path";
import { anotarBiblioteca, reconhecerBiblioteca } from "./biblioteca.js";
import {
  acharNavegador,
  type Capturador,
  Navegador,
  Playwright,
} from "./browser.js";
import {
  aplicarImagensDaArvore,
  capturarViaFetch,
  cssDoFonte,
} from "./capture.js";
import { aplicarComponentes, detectarComponentes } from "./components.js";
import { detectarProjeto } from "./detect.js";
import { descobrirRotas } from "./routes.js";
import { subirServidor } from "./server.js";
import {
  type AnaliseCaptura,
  type Bundle,
  type OpcoesBuild,
  TAMANHOS_PADRAO,
  type Tela,
  type Theme,
} from "./types.js";

export { detectarProjeto } from "./detect.js";
export { descobrirRotas } from "./routes.js";
export * from "./types.js";

export async function build(opcoes: OpcoesBuild): Promise<Bundle> {
  const pasta = resolve(opcoes.pasta);
  const projeto = detectarProjeto(pasta);
  const avisos: string[] = [];
  const rotas = opcoes.rotas?.length
    ? opcoes.rotas
    : descobrirRotas(projeto, avisos);
  const tamanhos = opcoes.tamanhos?.length ? opcoes.tamanhos : TAMANHOS_PADRAO;

  const servidor = await subirServidor(projeto);
  const telas: Tela[] = [];
  let theme: Theme = { claro: {}, escuro: {} };
  let captura: Bundle["captura"] = "fetch";
  let analise: AnaliseCaptura | undefined;

  // Playwright primeiro (Chromium dele, retângulos reais), CDP no
  // Chromium da máquina depois. Fetch só sem navegador — e com
  // exigirNavegador nem isso: a prova não valida estimativa.
  let navegador: Capturador | null = null;
  if (!opcoes.semNavegador) {
    try {
      navegador = await Playwright.abrir();
    } catch (erroPlaywright) {
      const binario = acharNavegador();
      if (binario) {
        try {
          navegador = await Navegador.abrir(binario);
        } catch (erroCdp) {
          avisos.push(
            `Playwright não abriu (${String(erroPlaywright)}); ` +
              `Chromium ${binario} também não (${String(erroCdp)})`,
          );
        }
      } else {
        avisos.push(String(erroPlaywright));
      }
    }
    if (navegador) captura = "navegador";
    else if (opcoes.exigirNavegador) {
      await servidor.fechar();
      throw new Error(
        "captura renderizada exigida e nenhum navegador abriu: " +
          avisos.join("; "),
      );
    } else {
      avisos.push(
        "captura via fetch+parse (sem retângulos): geometria estimada, " +
          "instale o Playwright pra captura renderizada",
      );
    }
  } else if (opcoes.exigirNavegador) {
    await servidor.fechar();
    throw new Error("--sem-navegador e --exigir-navegador se contradizem");
  }

  try {
    const cssFonte = cssDoFonte(pasta);
    for (const rota of rotas) {
      if (navegador) {
        for (const tamanho of tamanhos) {
          const urlRota = new URL(rota, servidor.url);
          const capturaRota = await navegador.capturar(urlRota.href, tamanho);
          await aplicarImagensDaArvore(capturaRota.raiz, urlRota);
          theme = mesclarTheme(theme, capturaRota.theme);
          analise ??= capturaRota.analise;
          telas.push({
            rota,
            titulo: capturaRota.titulo,
            tamanho,
            raiz: capturaRota.raiz,
          });
        }
      } else {
        const capturas = await capturarViaFetch(
          servidor.url,
          rota,
          cssFonte,
          tamanhos,
        );
        const primeira = capturas[0];
        if (primeira) {
          theme = mesclarTheme(theme, primeira.theme);
          analise ??= primeira.analise;
        }
        if (
          projeto.framework !== "html" &&
          primeira &&
          contarNos(primeira.raiz) <= 3
        ) {
          avisos.push(
            `rota ${rota} veio quase vazia via fetch (SPA renderiza no navegador); ` +
              "instale um Chromium/Chrome pra captura completa",
          );
        }
        capturas.forEach((capturaRota, i) => {
          const tamanho = tamanhos[i];
          if (!tamanho) return;
          telas.push({
            rota,
            titulo: capturaRota.titulo,
            tamanho,
            raiz: capturaRota.raiz,
          });
        });
      }
    }
  } finally {
    await navegador?.fechar();
    await servidor.fechar();
  }

  // Componentes contam uma vez por rota (não por tamanho), no
  // maior tamanho: é onde o layout está completo.
  const unicas = [...new Set(telas.map((t) => t.rota))].flatMap((rota) => {
    const daRota = telas.filter((t) => t.rota === rota);
    const maior = daRota.reduce((a, b) =>
      b.tamanho.largura > a.tamanho.largura ? b : a,
    );
    return maior ? [maior] : [];
  });
  const biblioteca = reconhecerBiblioteca(pasta);
  anotarBiblioteca(telas, biblioteca);
  const componentes = detectarComponentes(telas);
  aplicarComponentes(telas, componentes);
  return {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto,
    captura,
    ...(navegador ? { navegador: navegador.tipo } : {}),
    theme,
    componentes,
    biblioteca,
    telas,
    ...(analise ? { analise } : {}),
    avisos,
  };
}

function contarNos(no: { filhos: unknown[] }): number {
  return (
    1 +
    (no.filhos as { filhos: unknown[] }[]).reduce((s, f) => s + contarNos(f), 0)
  );
}

function mesclarTheme(atual: Theme, novo: Theme): Theme {
  const padrao = atual.padrao ?? novo.padrao;
  const claro = { ...novo.claro, ...atual.claro };
  const escuro = { ...novo.escuro, ...atual.escuro };
  const origens = { ...novo.origens, ...atual.origens };
  // Biblioteca separada em qualquer rota continua separada, menos
  // o que outra rota provou ser do projeto.
  const bibliotecaVars = [
    ...new Set([...(atual.bibliotecaVars ?? []), ...(novo.bibliotecaVars ?? [])]),
  ]
    .filter((nome) => !(nome in claro) && !(nome in escuro))
    .sort();
  return {
    claro,
    escuro,
    ...(padrao ? { padrao } : {}),
    ...(Object.keys(origens).length ? { origens } : {}),
    ...(bibliotecaVars.length ? { bibliotecaVars } : {}),
  };
}

export { anotarBiblioteca, reconhecerBiblioteca } from "./biblioteca.js";
export * from "./cores.js";
export * from "./fig.js";
export * from "./fig-bundle.js";
export * from "./kiwi.js";
export * from "./prova.js";
export * from "./relatorio.js";
