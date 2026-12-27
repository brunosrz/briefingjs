// Bundle antigo (old/builder) -> BundleGraph com identidade estável.
//
// Identidade: hash determinístico de rota + tamanho + caminho DOM
// (índices dos filhos desde a raiz). Mesma página, mesmo nó, mesmo
// id — entre rodadas, entre bundle, gabarito, .fig e comparador.
// Não é identidade semântica de fonte (isso exige instrumentação no
// build, pergunta aberta da issue): se o DOM muda de estrutura, o
// caminho muda e o id muda junto, declaradamente.

import { createHash } from "node:crypto";
import {
  ehNomeGenerico,
  nomearComponente,
} from "../../old/builder/src/components.js";
import type {
  Bundle as BundleAntigo,
  No,
} from "../../old/builder/src/types.js";
import type {
  BuilderId,
  BundleGraph,
  Edge,
  Entity,
  EntityKind,
  Gabarito,
  Provenance,
} from "./contracts.js";

/** Hash curto e estável (sha256 truncado) das partes dadas. */
export function stableHash(...partes: (string | number)[]): string {
  return createHash("sha256").update(partes.join("\u0000")).digest("hex").slice(0, 16);
}

export function entityId(kind: EntityKind, ...partes: (string | number)[]): string {
  return `${kind}:${stableHash(kind, ...partes)}`;
}

/** Id de nó: rota + tamanho da tela + caminho DOM. */
export function nodeId(rota: string, tamanho: string, caminhoDom: string): string {
  return entityId("no", rota, tamanho, caminhoDom);
}

export interface BundleToGraphOptions {
  builder?: BuilderId;
  site?: string;
  generatedAt?: string;
  limitations?: string[];
}

const VAR_RE = /var\(\s*(--[\w-]+)/g;

/**
 * Converte o bundle da captura antiga no grafo canônico:
 * entidades tela/nó/componente/token/asset, edges
 * contém/instância-de/usa-token/usa-asset, proveniência em tudo.
 */
export function bundleToGraph(
  bundle: BundleAntigo,
  options: BundleToGraphOptions = {},
): BundleGraph {
  const builder: BuilderId =
    options.builder ??
    (bundle.projeto.framework === "html"
      ? "html"
      : bundle.projeto.framework);
  const fonte = bundle.captura === "navegador" ? "captura-navegador" : "captura-fetch";
  const entities: Entity[] = [];
  const edges: Edge[] = [];
  const porId = new Map<string, Entity>();
  const adicionar = (entity: Entity): Entity => {
    const existente = porId.get(entity.id);
    if (existente) return existente;
    porId.set(entity.id, entity);
    entities.push(entity);
    return entity;
  };

  // Tokens: união claro/escuro, só do projeto (a captura separa
  // biblioteca em theme.bibliotecaVars). Origem vem da evidência
  // da coleta (theme.origens); bundle antigo sem evidência fica
  // "unknown" — é essa honestidade que impede o 1269/1269 de
  // passar calado.
  const tokenIds = new Map<string, string>();
  const nomesToken = new Set([
    ...Object.keys(bundle.theme.claro),
    ...Object.keys(bundle.theme.escuro),
  ]);
  for (const nome of [...nomesToken].sort()) {
    const id = entityId("token", nome);
    tokenIds.set(nome, id);
    adicionar({
      id,
      kind: "token",
      name: nome,
      provenance: { source: "theme", builder },
      payload: {
        ...(bundle.theme.claro[nome] !== undefined
          ? { claro: bundle.theme.claro[nome] }
          : {}),
        ...(bundle.theme.escuro[nome] !== undefined
          ? { escuro: bundle.theme.escuro[nome] }
          : {}),
        origin: bundle.theme.origens?.[nome]
          ? "project"
          : bundle.theme.bibliotecaVars?.includes(nome)
            ? "library"
            : "unknown",
        ...(bundle.theme.origens?.[nome]
          ? { originEvidence: bundle.theme.origens[nome] }
          : {}),
      },
    });
  }

  // Componentes detectados (repetição de subárvore). Nome genérico
  // de tag (Li/Link/Div/Campo/Svg/H2) nunca é identidade: bundle
  // antigo com nome genérico é renomeado aqui pela mesma derivação
  // semântica da detecção, com proveniência registrada.
  const componenteIds = new Map<string, string>();
  const componenteNomes = new Map<string, string>();
  bundle.componentes.forEach((componente, indice) => {
    const id = entityId("componente", componente.id);
    componenteIds.set(componente.id, id);
    const derivado = ehNomeGenerico(componente.nome)
      ? nomearComponente(componente.modelo, [componente.modelo], [], indice)
      : null;
    const nome = derivado?.nome ?? componente.nome;
    const nomeProveniencia =
      derivado?.proveniencia ?? componente.nomeProveniencia;
    componenteNomes.set(id, nome);
    adicionar({
      id,
      kind: "componente",
      name: nome,
      provenance: { source: "componentes", builder },
      component: { name: nome, isMaster: true },
      ...(componente.modelo.retangulo
        ? {
            rect: {
              x: componente.modelo.retangulo.x,
              y: componente.modelo.retangulo.y,
              width: componente.modelo.retangulo.largura,
              height: componente.modelo.retangulo.altura,
            },
          }
        : {}),
      payload: {
        ocorrencias: componente.ocorrencias,
        ...(nomeProveniencia ? { nomeProveniencia } : {}),
        ...(derivado ? { nomeOriginalGenerico: componente.nome } : {}),
        ...(componente.variantes ? { variantes: componente.variantes } : {}),
        modelo: componente.modelo as unknown as Record<string, unknown>,
      },
    });
  });

  const assetIds = new Map<string, string>();
  const assetDe = (no: No, provenance: Provenance): string | undefined => {
    if (!no.imagem) return undefined;
    const existente = assetIds.get(no.imagem.src);
    if (existente) return existente;
    const id = entityId("asset", no.imagem.src);
    assetIds.set(no.imagem.src, id);
    adicionar({
      id,
      kind: "asset",
      name: no.imagem.src.split("/").pop() || no.imagem.src,
      provenance,
      payload: {
        src: no.imagem.src,
        tipo: no.imagem.tipo,
        ...(no.imagem.largura !== undefined ? { largura: no.imagem.largura } : {}),
        ...(no.imagem.altura !== undefined ? { altura: no.imagem.altura } : {}),
        // Os bytes ficam no bundle antigo/gabarito; o grafo é índice.
        hasData: no.imagem.dados.length > 0,
      },
    });
    return id;
  };

  for (const tela of bundle.telas) {
    const tamanho = `${tela.tamanho.nome}:${tela.tamanho.largura}x${tela.tamanho.altura}`;
    // Id da tela no formato frame:rota@breakpoint: é o frame que o
    // comparador espera casar com o gabarito.
    const telaId = `frame:${tela.rota}@${tela.tamanho.nome}`;
    adicionar({
      id: telaId,
      kind: "tela",
      name: `${tela.titulo || tela.rota} @ ${tela.tamanho.nome}`,
      provenance: { source: fonte, builder, route: tela.rota },
      route: tela.rota,
      breakpoint: tela.tamanho.nome,
      title: tela.titulo,
      rect: {
        x: 0,
        y: 0,
        width: tela.tamanho.largura,
        height: tela.raiz.retangulo?.altura ?? tela.tamanho.altura,
      },
      payload: { largura: tela.tamanho.largura, altura: tela.tamanho.altura },
    });

    const visitar = (no: No, caminho: string, paiId: string): void => {
      const id = nodeId(tela.rota, tamanho, caminho);
      const provenance: Provenance = { source: fonte, builder, route: tela.rota };
      const componenteId = no.componente
        ? componenteIds.get(no.componente)
        : undefined;
      adicionar({
        id,
        kind: "no",
        name: nomeDoNo(no),
        provenance,
        route: tela.rota,
        breakpoint: tela.tamanho.nome,
        tag: no.tag,
        ...(no.texto ? { text: no.texto } : {}),
        ...(no.classes.length ? { classes: no.classes } : {}),
        ...(Object.keys(no.estilos).length ? { styles: no.estilos } : {}),
        ...(no.retangulo
          ? {
              rect: {
                x: no.retangulo.x,
                y: no.retangulo.y,
                width: no.retangulo.largura,
                height: no.retangulo.altura,
              },
            }
          : {}),
        ...(componenteId ? { componentId: componenteId } : {}),
        ...(componenteId
          ? {
              component: {
                name: componenteNomes.get(componenteId) ?? componenteId,
                masterId: componenteId,
                isMaster: false,
              },
            }
          : {}),
        parentId: paiId,
        ...(no.imagem
          ? {
              imagem: {
                src: no.imagem.src,
                tipo: no.imagem.tipo,
                ...(no.imagem.largura !== undefined
                  ? { largura: no.imagem.largura }
                  : {}),
                ...(no.imagem.altura !== undefined
                  ? { altura: no.imagem.altura }
                  : {}),
                ...(no.imagem.dados
                  ? {
                      hash: createHash("sha256")
                        .update(no.imagem.dados)
                        .digest("hex"),
                    }
                  : {}),
              },
            }
          : {}),
        payload: {
          caminhoDom: caminho,
          ...(no.id ? { domId: no.id } : {}),
          ...(no.oculto ? { oculto: true } : {}),
          ...(no.atributos ? { atributos: no.atributos } : {}),
          ...(no.biblioteca ? { biblioteca: no.biblioteca } : {}),
        },
      });
      edges.push({ from: paiId, to: id, kind: "contem" });
      if (componenteId) {
        edges.push({ from: id, to: componenteId, kind: "instancia-de" });
      }
      const assetId = assetDe(no, provenance);
      if (assetId) edges.push({ from: id, to: assetId, kind: "usa-asset" });
      for (const valor of Object.values(no.estilos)) {
        for (const match of valor.matchAll(VAR_RE)) {
          const tokenId = match[1] ? tokenIds.get(match[1]) : undefined;
          if (tokenId) edges.push({ from: id, to: tokenId, kind: "usa-token" });
        }
      }
      no.filhos.forEach((filho, indice) => {
        visitar(filho, caminho === "" ? String(indice) : `${caminho}.${indice}`, id);
      });
    };
    visitar(tela.raiz, "", telaId);
  }

  // Edges duplicadas (mesmo token usado em vários estilos do nó)
  // viram uma só: relação é conjunto, não contagem.
  const edgesUnicas = [
    ...new Map(edges.map((e) => [`${e.from}|${e.kind}|${e.to}`, e])).values(),
  ];

  const counts: Record<EntityKind, number> = {
    tela: 0,
    no: 0,
    componente: 0,
    token: 0,
    asset: 0,
  };
  for (const entity of entities) counts[entity.kind]++;

  const limitations = [...(options.limitations ?? []), ...bundle.avisos];
  if (bundle.captura !== "navegador") {
    limitations.push(
      "captura via fetch+parse: geometria estimada, sem retângulos reais",
    );
  }
  limitations.push(
    "Figma real provado no lab html em 2026-12-26; esta emissão não foi reimportada nesta rodada",
  );

  return {
    version: 1,
    kind: "briefingjs/bundle-graph",
    entities,
    edges: edgesUnicas,
    counts: {
      nodes: entities.length,
      components: counts.componente,
      instances: edgesUnicas.filter((e) => e.kind === "instancia-de").length,
      // images = <img>/asset de imagem; canvas capturado tem
      // imagem (bitmap) mas conta em canvas, e svg em svgs — mesma
      // definição do normalizeGraph do comparador. Contar canvas
      // aqui inflava 96 -> 128 e reprovava contagens sem divergência.
      images: entities.filter(
        (e) => e.kind === "no" && e.imagem && e.tag !== "canvas" && e.tag !== "svg",
      ).length,
      svgs: entities.filter((e) => e.kind === "no" && e.tag === "svg").length,
      texts: entities.filter((e) => e.kind === "no" && e.text).length,
    },
    theme: themeDoBundle(bundle),
    manifest: {
      builder,
      site: options.site ?? bundle.projeto.nome,
      figmaReal: "not-proved",
      generatedAt: options.generatedAt ?? bundle.geradoEm,
      routes: [...new Set(bundle.telas.map((t) => t.rota))],
      capture: bundle.captura,
      counts,
      limitations,
    },
  };
}

// Theme com evidência de origem; o cast é porque ThemeModel
// (contracts.ts) ainda não declara origens/bibliotecaVars — os
// campos viajam no JSON e buildTheme os lê.
function themeDoBundle(bundle: BundleAntigo): BundleGraph["theme"] {
  return {
    claro: bundle.theme.claro,
    escuro: bundle.theme.escuro,
    ...(bundle.theme.padrao ? { padrao: bundle.theme.padrao } : {}),
    ...(bundle.theme.origens ? { origens: bundle.theme.origens } : {}),
    ...(bundle.theme.bibliotecaVars
      ? { bibliotecaVars: bundle.theme.bibliotecaVars }
      : {}),
  } as BundleGraph["theme"];
}

function nomeDoNo(no: No): string {
  const rotulo =
    no.atributos?.["data-component"] ??
    no.atributos?.["data-testid"] ??
    no.atributos?.["data-slot"] ??
    no.atributos?.["aria-label"] ??
    (no.texto ? no.texto.trim().slice(0, 40) : undefined);
  return rotulo ? `${no.tag} ${rotulo}` : no.tag;
}

/**
 * Gabarito separado a partir da mesma captura que gerou o bundle:
 * verdade renderizada do artefato de produção, gravada antes da
 * emissão para o comparador conferir bundle/prova/.fig contra ela.
 */
export function gabaritoFromBundle(
  bundle: BundleAntigo,
  options: { builder: BuilderId; site: string; baseUrl: string },
): Gabarito {
  // Clone anotado: cada nó ganha o id estável do grafo (o id do DOM
  // vai pra atributos), pra o comparador casar gabarito × grafo nó
  // a nó sem chute.
  const anotar = (no: No, rota: string, tamanho: string, caminho: string): No => ({
    ...no,
    id: nodeId(rota, tamanho, caminho),
    ...(no.id
      ? { atributos: { ...no.atributos, "data-dom-id": no.id } }
      : {}),
    filhos: no.filhos.map((filho, indice) =>
      anotar(filho, rota, tamanho, caminho === "" ? String(indice) : `${caminho}.${indice}`),
    ),
  });
  const telas = bundle.telas.map((tela) => ({
    rota: tela.rota,
    titulo: tela.titulo,
    tamanho: tela.tamanho,
    raiz: anotar(
      tela.raiz,
      tela.rota,
      `${tela.tamanho.nome}:${tela.tamanho.largura}x${tela.tamanho.altura}`,
      "",
    ),
  }));
  return {
    version: 1,
    kind: "briefingjs/gabarito",
    provenance:
      "build de produção servido (artefato do motor) e capturado com navegador",
    capturedAt: bundle.geradoEm,
    builder: options.builder,
    site: options.site,
    baseUrl: options.baseUrl,
    capture: bundle.captura,
    ...(bundle.navegador ? { browser: bundle.navegador } : {}),
    screens: bundle.telas.map((tela) => ({
      route: tela.rota,
      breakpoint: {
        name: tela.tamanho.nome,
        width: tela.tamanho.largura,
        height: tela.tamanho.altura,
      },
      title: tela.titulo,
      root: tela.raiz,
    })),
    telas,
    componentes: bundle.componentes.map((componente, indice) => ({
      id: entityId("componente", componente.id),
      nome: ehNomeGenerico(componente.nome)
        ? nomearComponente(componente.modelo, [componente.modelo], [], indice).nome
        : componente.nome,
      modelo: componente.modelo,
    })),
    theme: themeDoBundle(bundle),
    limitations: [
      ...bundle.avisos,
      ...(bundle.captura !== "navegador"
        ? ["gabarito via fetch+parse: sem fidelidade visual"]
        : []),
    ],
  };
}
