// Bundle de captura -> BundleGraph com identidade estável.
//
// Identidade: hash determinístico de rota + tamanho + caminho DOM
// (índices dos filhos desde a raiz). Mesma página, mesmo nó, mesmo
// id — entre rodadas, entre bundle, gabarito, .fig e comparador.
// Não é identidade semântica de fonte (isso exige instrumentação no
// build, pergunta aberta da issue): se o DOM muda de estrutura, o
// caminho muda e o id muda junto, declaredmente.

import { createHash } from "node:crypto";
import {
  entityId as brandEntityId,
  nodeId as brandNodeId,
  type EntityId,
  type NodeId,
  toJsonObject,
  toJsonValue,
} from "../vtypes/index.js";
import { isGenericName, nameComponent } from "./components.js";
import type {
  BuilderId,
  BundleGraph,
  Edge,
  Entity,
  EntityKind,
  Provenance,
  Reference,
} from "./contracts.js";
import type { CaptureBundle, CaptureNode } from "./model.js";

/** Hash curto e estável (sha256 truncado) das partes dadas. */
export function stableHash(...partes: (string | number)[]): string {
  return createHash("sha256")
    .update(partes.join("\u0000"))
    .digest("hex")
    .slice(0, 16);
}

export function entityId(
  kind: EntityKind,
  ...partes: (string | number)[]
): EntityId {
  return brandEntityId(`${kind}:${stableHash(kind, ...partes)}`);
}

/** Id de nó: rota + tamanho da tela + path DOM. */
export function nodeId(
  route: string,
  size: string,
  caminhoDom: string,
): NodeId {
  return brandNodeId(entityId("no", route, size, caminhoDom));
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
  bundle: CaptureBundle,
  options: BundleToGraphOptions = {},
): BundleGraph {
  const builder: BuilderId =
    options.builder ??
    (bundle.project.framework === "html" ? "html" : bundle.project.framework);
  const fonte =
    bundle.captureMode === "browser"
      ? "captureMode-browser"
      : "captureMode-fetch";
  const entities: Entity[] = [];
  const edges: Edge[] = [];
  const porId = new Map<string, Entity>();
  const adicionar = (entity: Entity): Entity => {
    const existing = porId.get(entity.id);
    if (existing) return existing;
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
    ...Object.keys(bundle.theme.light),
    ...Object.keys(bundle.theme.dark),
  ]);
  for (const name of [...nomesToken].sort()) {
    const id = entityId("token", name);
    tokenIds.set(name, id);
    adicionar({
      id,
      kind: "token",
      name: name,
      provenance: { source: "theme", builder },
      payload: {
        ...(bundle.theme.light[name] !== undefined
          ? { light: bundle.theme.light[name] }
          : {}),
        ...(bundle.theme.dark[name] !== undefined
          ? { dark: bundle.theme.dark[name] }
          : {}),
        origin: bundle.theme.origins?.[name]
          ? "project"
          : bundle.theme.libraryVars?.includes(name)
            ? "library"
            : "unknown",
        ...(bundle.theme.origins?.[name]
          ? { originEvidence: bundle.theme.origins[name] }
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
  bundle.components.forEach((component, index) => {
    const id = entityId("component", component.id);
    componenteIds.set(component.id, id);
    const derivado = isGenericName(component.name)
      ? nameComponent(component.model, [component.model], [], index)
      : null;
    const name = derivado?.name ?? component.name;
    const nameProvenance = derivado?.provenance ?? component.nameProvenance;
    componenteNomes.set(id, name);
    adicionar({
      id,
      kind: "component",
      name: name,
      provenance: { source: "components", builder },
      component: { name: name, isMaster: true },
      ...(component.model.rect
        ? {
            rect: {
              x: component.model.rect.x,
              y: component.model.rect.y,
              width: component.model.rect.width,
              height: component.model.rect.height,
            },
          }
        : {}),
      payload: {
        occurrences: component.occurrences,
        ...(nameProvenance ? { nameProvenance } : {}),
        ...(derivado ? { nomeOriginalGenerico: component.name } : {}),
        ...(component.variants ? { variants: component.variants } : {}),
        model: toJsonObject(component.model),
      },
    });
  });

  const assetIds = new Map<string, string>();
  const assetDe = (
    no: CaptureNode,
    provenance: Provenance,
  ): string | undefined => {
    if (!no.image) return undefined;
    const existing = assetIds.get(no.image.src);
    if (existing) return existing;
    const id = entityId("asset", no.image.src);
    assetIds.set(no.image.src, id);
    adicionar({
      id,
      kind: "asset",
      name: no.image.src.split("/").pop() || no.image.src,
      provenance,
      payload: {
        src: no.image.src,
        kind: no.image.kind,
        ...(no.image.width !== undefined ? { width: no.image.width } : {}),
        ...(no.image.height !== undefined ? { height: no.image.height } : {}),
        // Os bytes ficam no bundle antigo/gabarito; o grafo é índice.
        hasData: no.image.data.length > 0,
      },
    });
    return id;
  };

  for (const screen of bundle.screens) {
    const size = `${screen.size.name}:${screen.size.width}x${screen.size.height}`;
    // Id da tela no formato frame:rota@breakpoint: é o frame que o
    // comparador espera casar com o gabarito.
    const telaId = `frame:${screen.route}@${screen.size.name}`;
    adicionar({
      id: telaId,
      kind: "screen",
      name: `${screen.title || screen.route} @ ${screen.size.name}`,
      provenance: { source: fonte, builder, route: screen.route },
      route: screen.route,
      breakpoint: screen.size.name,
      title: screen.title,
      rect: {
        x: 0,
        y: 0,
        width: screen.size.width,
        height: screen.root.rect?.height ?? screen.size.height,
      },
      payload: { width: screen.size.width, height: screen.size.height },
    });

    const visitar = (no: CaptureNode, path: string, paiId: string): void => {
      const id = nodeId(screen.route, size, path);
      const provenance: Provenance = {
        source: fonte,
        builder,
        route: screen.route,
      };
      const componenteId = no.component
        ? componenteIds.get(no.component)
        : undefined;
      adicionar({
        id,
        kind: "no",
        name: nomeDoNo(no),
        provenance,
        route: screen.route,
        breakpoint: screen.size.name,
        tag: no.tag,
        ...(no.text ? { text: no.text } : {}),
        ...(no.classes.length ? { classes: no.classes } : {}),
        ...(Object.keys(no.styles).length ? { styles: no.styles } : {}),
        ...(no.rect
          ? {
              rect: {
                x: no.rect.x,
                y: no.rect.y,
                width: no.rect.width,
                height: no.rect.height,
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
        ...(no.image
          ? {
              image: {
                src: no.image.src,
                kind: no.image.kind,
                ...(no.image.width !== undefined
                  ? { width: no.image.width }
                  : {}),
                ...(no.image.height !== undefined
                  ? { height: no.image.height }
                  : {}),
                ...(no.image.data
                  ? {
                      hash: createHash("sha256")
                        .update(no.image.data)
                        .digest("hex"),
                    }
                  : {}),
              },
            }
          : {}),
        payload: {
          caminhoDom: path,
          ...(no.id ? { domId: no.id } : {}),
          ...(no.hidden ? { hidden: true } : {}),
          ...(no.attributes ? { attributes: no.attributes } : {}),
          ...(no.library ? { library: toJsonValue(no.library) } : {}),
        },
      });
      edges.push({ from: paiId, to: id, kind: "contem" });
      if (componenteId) {
        edges.push({ from: id, to: componenteId, kind: "instance-de" });
      }
      const assetId = assetDe(no, provenance);
      if (assetId) edges.push({ from: id, to: assetId, kind: "usa-asset" });
      for (const value of Object.values(no.styles)) {
        for (const match of value.matchAll(VAR_RE)) {
          const tokenId = match[1] ? tokenIds.get(match[1]) : undefined;
          if (tokenId) edges.push({ from: id, to: tokenId, kind: "usa-token" });
        }
      }
      no.children.forEach((filho, index) => {
        visitar(filho, path === "" ? String(index) : `${path}.${index}`, id);
      });
    };
    visitar(screen.root, "", telaId);
  }

  // Edges duplicadas (mesmo token usado em vários estilos do nó)
  // viram uma só: relação é conjunto, não count.
  const edgesUnicas = [
    ...new Map(edges.map((e) => [`${e.from}|${e.kind}|${e.to}`, e])).values(),
  ];

  const counts: Record<EntityKind, number> = {
    screen: 0,
    no: 0,
    component: 0,
    token: 0,
    asset: 0,
  };
  for (const entity of entities) counts[entity.kind]++;

  const limitations = [...(options.limitations ?? []), ...bundle.warnings];
  if (bundle.captureMode !== "browser") {
    limitations.push(
      "captureMode via fetch+parse: geometria estimada, sem retângulos reais",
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
      components: counts.component,
      instances: edgesUnicas.filter((e) => e.kind === "instance-de").length,
      // images = <img>/asset de imagem; canvas capturado tem
      // imagem (bitmap) mas conta em canvas, e svg em svgs — mesma
      // definição do normalizeGraph do comparador. Contar canvas
      // aqui inflava 96 -> 128 e reprovava contagens sem divergência.
      images: entities.filter((e) => e.kind === "no" && e.tag === "img").length,
      svgs: entities.filter((e) => e.kind === "no" && e.tag === "svg").length,
      texts: entities.filter((e) => e.kind === "no" && e.text).length,
    },
    theme: themeFromBundle(bundle),
    manifest: {
      builder,
      site: options.site ?? bundle.project.name,
      figmaReal: "not-proved",
      generatedAt: options.generatedAt ?? bundle.generatedAt,
      routes: [...new Set(bundle.screens.map((t) => t.route))],
      capture: bundle.captureMode,
      counts,
      limitations,
    },
  };
}

// Theme com evidência de origem; o cast é porque ThemeModel
// (contracts.ts) ainda não declara origens/bibliotecaVars — os
// campos viajam no JSON e buildTheme os lê.
function themeFromBundle(bundle: CaptureBundle): BundleGraph["theme"] {
  return {
    light: bundle.theme.light,
    dark: bundle.theme.dark,
    ...(bundle.theme.defaultMode
      ? { defaultMode: bundle.theme.defaultMode }
      : {}),
    ...(bundle.theme.origins ? { origins: bundle.theme.origins } : {}),
    ...(bundle.theme.libraryVars
      ? { libraryVars: bundle.theme.libraryVars }
      : {}),
  } as BundleGraph["theme"];
}

function nomeDoNo(no: CaptureNode): string {
  const label =
    no.attributes?.["data-component"] ??
    no.attributes?.["data-testid"] ??
    no.attributes?.["data-slot"] ??
    no.attributes?.["aria-label"] ??
    (no.text ? no.text.trim().slice(0, 40) : undefined);
  return label ? `${no.tag} ${label}` : no.tag;
}

/**
 * Gabarito separado a partir da mesma captura que gerou o bundle:
 * verdade renderizada do artefato de produção, gravada antes da
 * emissão para o comparador conferir bundle/prova/.fig contra ela.
 */
export function referenceFromBundle(
  bundle: CaptureBundle,
  options: { builder: BuilderId; site: string; baseUrl: string },
): Reference {
  // Clone anotado: cada nó ganha o id estável do grafo (o id do DOM
  // vai pra atributos), pra o comparador casar gabarito × grafo nó
  // a nó sem chute.
  const anotar = (
    no: CaptureNode,
    route: string,
    size: string,
    path: string,
  ): CaptureNode => ({
    ...no,
    id: nodeId(route, size, path),
    ...(no.id
      ? { attributes: { ...no.attributes, "data-dom-id": no.id } }
      : {}),
    children: no.children.map((filho, index) =>
      anotar(
        filho,
        route,
        size,
        path === "" ? String(index) : `${path}.${index}`,
      ),
    ),
  });
  const screens = bundle.screens.map((screen) => ({
    route: screen.route,
    title: screen.title,
    size: screen.size,
    root: anotar(
      screen.root,
      screen.route,
      `${screen.size.name}:${screen.size.width}x${screen.size.height}`,
      "",
    ),
  }));
  return {
    version: 1,
    kind: "briefingjs/reference",
    provenance:
      "build de produção servido (artefato do motor) e capturado com browser",
    capturedAt: bundle.generatedAt,
    builder: options.builder,
    site: options.site,
    baseUrl: options.baseUrl,
    capture: bundle.captureMode,
    ...(bundle.browser ? { browser: bundle.browser } : {}),
    screens: bundle.screens.map((screen) => ({
      route: screen.route,
      breakpoint: {
        name: screen.size.name,
        width: screen.size.width,
        height: screen.size.height,
      },
      title: screen.title,
      root: screen.root,
    })),
    captureScreens: screens,
    components: bundle.components.map((component, index) => ({
      id: entityId("component", component.id),
      name: isGenericName(component.name)
        ? nameComponent(component.model, [component.model], [], index).name
        : component.name,
      model: component.model,
    })),
    theme: themeFromBundle(bundle),
    limitations: [
      ...bundle.warnings,
      ...(bundle.captureMode !== "browser"
        ? ["reference via fetch+parse: sem fidelidade visual"]
        : []),
    ],
  };
}
