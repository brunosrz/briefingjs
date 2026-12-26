import { resolve } from "node:path";
import { anotarBiblioteca, reconhecerBiblioteca } from "./biblioteca.js";
import { acharNavegador, Navegador } from "./browser.js";
import { capturarViaFetch, cssDoFonte } from "./capture.js";
import { aplicarComponentes, detectarComponentes } from "./components.js";
import { detectarProjeto } from "./detect.js";
import { descobrirRotas } from "./routes.js";
import { subirServidor } from "./server.js";
import {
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

  const binario = opcoes.semNavegador ? null : acharNavegador();
  let navegador: Navegador | null = null;
  if (binario) {
    try {
      navegador = await Navegador.abrir(binario);
      captura = "navegador";
    } catch (erro) {
      avisos.push(
        `navegador ${binario} não abriu (${String(erro)}); usando fetch+parse`,
      );
    }
  } else if (!opcoes.semNavegador) {
    avisos.push(
      "nenhum Chromium/Chrome encontrado; captura via fetch+parse (sem retângulos)",
    );
  }

  try {
    const cssFonte = cssDoFonte(pasta);
    for (const rota of rotas) {
      if (navegador) {
        for (const tamanho of tamanhos) {
          const capturaRota = await navegador.capturar(
            new URL(rota, servidor.url).href,
            tamanho,
          );
          theme = mesclarTheme(theme, capturaRota.theme);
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
        if (primeira) theme = mesclarTheme(theme, primeira.theme);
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
    navegador?.fechar();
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
  const componentes = detectarComponentes(unicas);
  aplicarComponentes(telas, componentes);
  return {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto,
    captura,
    theme,
    componentes,
    biblioteca,
    telas,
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
  return {
    claro: { ...novo.claro, ...atual.claro },
    escuro: { ...novo.escuro, ...atual.escuro },
    ...(padrao ? { padrao } : {}),
  };
}

export { anotarBiblioteca, reconhecerBiblioteca } from "./biblioteca.js";
export * from "./fig.js";
export * from "./fig-bundle.js";
export * from "./kiwi.js";
export * from "./prova.js";
