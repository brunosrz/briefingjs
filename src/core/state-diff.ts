// Sinal de estado generico (issue #55, bloco 1): componente com
// variante nasce do diff entre telas do mesmo breakpoint, tema e
// idioma em estados diferentes — nunca de nome/classe de um site.
// Tema, idioma e breakpoint nao pareiam, logo nao geram variante.
//
// Widget de abas e o caso com semantica padrao da plataforma:
// role=tablist/tab (aria-selected) + paineis role=tabpanel,
// aria-controls ou grupo de irmaos cuja visibilidade gira entre
// estados. Barra e painel sao componentes separados ligados pelo
// mesmo eixo; heading/eyebrow da secao ficam fora dos dois porque
// nao mudam entre estados.

import type { CaptureNode, ComponentModel, Screen } from "./model.js";

export interface StateComponentDraft {
  name: string;
  nameProvenance: string;
  componentKind: "tab-bar" | "tab-panels";
  stateAxis: string;
  variantModels: {
    name: string;
    label?: string;
    model: CaptureNode;
    /** No capturado de onde o clone nasceu (marcar aninhado). */
    source?: CaptureNode;
    state?: string;
  }[];
  modelTheme?: "dark" | "light";
  model: CaptureNode;
  occurrences: number;
  /** Nos capturados que pertencem a este componente (todas as telas). */
  nodes: CaptureNode[];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function slug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function pascal(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-zA-Z0-9]+/)
    .filter((part) => part !== "")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

interface Found {
  node: CaptureNode;
  ancestors: CaptureNode[];
}

function findAll(
  root: CaptureNode,
  predicate: (node: CaptureNode) => boolean,
): Found[] {
  const out: Found[] = [];
  const walk = (node: CaptureNode, ancestors: CaptureNode[]): void => {
    if (predicate(node)) out.push({ node, ancestors });
    for (const child of node.children) walk(child, [...ancestors, node]);
  };
  walk(root, []);
  return out;
}

function roleOf(node: CaptureNode): string {
  return (node.attributes?.role ?? "").trim().toLowerCase();
}

function tabsOf(bar: CaptureNode): CaptureNode[] {
  const direct = bar.children.filter((child) => roleOf(child) === "tab");
  if (direct.length > 0) return direct;
  return findAll(bar, (node) => roleOf(node) === "tab").map((f) => f.node);
}

function selectedTab(bar: CaptureNode): CaptureNode | null {
  return (
    tabsOf(bar).find(
      (tab) =>
        tab.attributes?.["aria-selected"] === "true" ||
        tab.attributes?.["data-state"] === "active" ||
        tab.attributes?.["aria-current"] !== undefined,
    ) ?? null
  );
}

function textOf(node: CaptureNode): string {
  if (node.text?.trim()) return node.text.trim();
  for (const child of node.children) {
    const text = textOf(child);
    if (text) return text;
  }
  return "";
}

/** Valores data-* declarados num no (identidade generica do valor). */
function dataValues(node: CaptureNode): string[] {
  return Object.entries(node.attributes ?? {})
    .filter(([name]) => name.startsWith("data-") && name !== "data-state")
    .map(([, value]) => value)
    .filter((value) => value !== "");
}

function tabValue(tab: CaptureNode, panelValues: Set<string>): string {
  for (const value of dataValues(tab)) {
    if (panelValues.has(value)) return value;
  }
  const controls = tab.attributes?.["aria-controls"];
  if (controls && panelValues.has(controls)) return controls;
  const own = dataValues(tab)[0];
  if (own) return own;
  if (tab.id) return tab.id;
  return slug(textOf(tab)) || "tab";
}

function panelValue(panel: CaptureNode): string {
  return dataValues(panel)[0] ?? panel.id ?? slug(textOf(panel));
}

/**
 * Paineis de um tablist: alvo de aria-controls, role=tabpanel, ou
 * grupo de irmaos (mesmo pai) cuja visibilidade gira entre estados.
 * Busca sobe ancestrais ate achar grupo com >=2 candidatos; heading
 * e barra nunca entram porque nao giram visibilidade.
 */
function panelsFor(
  screen: Screen,
  bar: Found,
  tabs: CaptureNode[],
): CaptureNode[] {
  const byId = new Map<string, CaptureNode>();
  for (const found of findAll(screen.root, () => true)) {
    if (found.node.id) byId.set(found.node.id, found.node);
  }
  const controlled = tabs
    .map((tab) => tab.attributes?.["aria-controls"])
    .filter((id): id is string => id !== undefined)
    .map((id) => byId.get(id))
    .filter((node): node is CaptureNode => node !== undefined);
  if (controlled.length >= 2) return controlled;

  const tabValues = new Set(tabs.flatMap((tab) => dataValues(tab)));
  for (let depth = bar.ancestors.length - 1; depth >= 0; depth--) {
    const ancestor = bar.ancestors[depth] as CaptureNode;
    const candidates = findAll(
      ancestor,
      (node) =>
        node !== bar.node &&
        (roleOf(node) === "tabpanel" ||
          dataValues(node).some((value) => tabValues.has(value))),
    )
      .map((found) => found.node)
      .filter(
        (node) =>
          !tabs.includes(node) &&
          // Painel pode conter tablist aninhado proprio (editor
          // com abas de arquivo): exclui so quem contem ESTA barra.
          findAll(node, (inner) => inner === bar.node).length === 0,
      );
    // So o nivel mais raso de candidato: painel nao contem painel.
    const shallow = candidates.filter(
      (node) =>
        !candidates.some(
          (other) =>
            other !== node &&
            findAll(other, (inner) => inner === node).length > 0,
        ),
    );
    // Painel de aba: um visivel por vez. Grupo com varios
    // visiveis e coincidencia de data-* em outro widget (nos do
    // grafo com valor igual ao da aba aninhada), nao painel.
    if (
      shallow.length >= 1 &&
      shallow.filter((node) => node.hidden !== true).length <= 1
    )
      return shallow;
    if (ancestor.tag === "section" || ancestor.tag === "main") break;
  }
  return [];
}

/** Assinatura de conteudo: texto/atributo/estrutura, sem geometria. */
function contentSignature(node: CaptureNode): string {
  return JSON.stringify({
    tag: node.tag,
    id: node.id,
    classes: node.classes,
    attributes: node.attributes,
    text: node.text,
    hidden: node.hidden,
    children: node.children.map(contentSignature),
  });
}

interface ContentRegion {
  /** Niveis acima da barra ate o pai da regiao (1 = pai direto). */
  ancestorLevels: number;
  childIndex: number;
}

function regionNode(bar: Found, region: ContentRegion): CaptureNode | null {
  const parent = bar.ancestors[bar.ancestors.length - region.ancestorLevels];
  return parent?.children[region.childIndex] ?? null;
}

/**
 * Tablist sem tabpanel (conteudo troca no mesmo no, ex.: editor
 * com arquivos): a regiao e o irmao da barra (ou de um ancestral
 * dela) cujo conteudo difere entre selecoes, com a barra visivel.
 * Heading/toolbar estaticos nao diferem e ficam fora; mais de um
 * irmao diferindo no mesmo nivel e diff contaminado, sem regiao.
 */
function contentRegionFor(
  entries: { bar: Found; value: string | null }[],
): ContentRegion | null {
  const selected = entries.filter(
    (entry): entry is { bar: Found; value: string } =>
      entry.value !== null &&
      entry.bar.node.hidden !== true &&
      entry.bar.ancestors.every((ancestor) => ancestor.hidden !== true),
  );
  if (new Set(selected.map((entry) => entry.value)).size < 2) return null;
  const maxLevels = Math.min(
    ...selected.map((entry) => entry.bar.ancestors.length),
  );
  for (let levels = 1; levels <= maxLevels; levels++) {
    const parents = selected.map(
      (entry) =>
        entry.bar.ancestors[entry.bar.ancestors.length - levels] as CaptureNode,
    );
    if (
      parents.some(
        (parent) =>
          parent.tag === "section" ||
          parent.tag === "main" ||
          parent.tag === "body",
      )
    )
      break;
    const childCount = Math.min(
      ...parents.map((parent) => parent.children.length),
    );
    const differing: number[] = [];
    for (let index = 0; index < childCount; index++) {
      const nodes = parents.map(
        (parent) => parent.children[index] as CaptureNode,
      );
      // O filho no caminho da barra nao e regiao (contem a barra).
      if (
        nodes.some(
          (node, entryIndex) =>
            node ===
              (selected[entryIndex] as (typeof selected)[number]).bar.node ||
            findAll(
              node,
              (inner) =>
                inner ===
                (selected[entryIndex] as (typeof selected)[number]).bar.node,
            ).length > 0,
        )
      )
        continue;
      if (nodes.some((node) => roleOf(node) === "tablist")) continue;
      const signatures = new Map<string, string>();
      selected.forEach((entry, entryIndex) => {
        if (!signatures.has(entry.value))
          signatures.set(
            entry.value,
            contentSignature(nodes[entryIndex] as CaptureNode),
          );
      });
      if (new Set(signatures.values()).size > 1) differing.push(index);
    }
    if (differing.length === 1)
      return { ancestorLevels: levels, childIndex: differing[0] as number };
    if (differing.length > 1) return null;
  }
  return null;
}

function breakpointOf(screen: Screen): string {
  return screen.size.name.split("·")[0] ?? screen.size.name;
}

interface ScreenGroup {
  key: string;
  breakpoint: string;
  base: Screen;
  states: Screen[];
  width: number;
  dark: boolean;
}

function screenGroups(screens: Screen[]): ScreenGroup[] {
  const groups = new Map<string, Screen[]>();
  for (const screen of screens) {
    const key = [
      screen.route,
      breakpointOf(screen),
      screen.themeName ?? "",
      screen.language ?? "",
    ].join("|");
    const group = groups.get(key) ?? [];
    group.push(screen);
    groups.set(key, group);
  }
  const out: ScreenGroup[] = [];
  for (const [key, group] of groups) {
    const base = group.find((screen) => screen.state === undefined);
    const states = group.filter((screen) => screen.state !== undefined);
    if (!base || states.length === 0) continue;
    out.push({
      key,
      breakpoint: breakpointOf(base),
      base,
      states,
      width: base.size.width,
      dark: base.themeName === "dark" || base.themeName === "escuro",
    });
  }
  // Grupo representativo: maior largura, tema escuro primeiro — o
  // modelo do componente nasce onde o site abre em tamanho cheio.
  return out.sort(
    (a, b) => b.width - a.width || Number(b.dark) - Number(a.dark),
  );
}

/**
 * Componentes de estado detectados por diff. Cada eixo gera barra
 * e painel separados; sem mudanca de selecao entre estados, nenhum
 * eixo nasce (sem diff nao inventa variante).
 */
export function detectStateComponents(
  screens: Screen[],
): StateComponentDraft[] {
  // Eixo por identidade (label + valores das abas): grupos
  // diferentes (tema/breakpoint) podem revelar eixos diferentes
  // (aninhado so visivel num estado/tema); fica o par com mais
  // variantes observadas, modelo do grupo representativo.
  interface AxisCandidate {
    pair: StateComponentDraft[];
    baseKey: string;
    breakpoint: string;
    width: number;
  }
  const draftsByAxis = new Map<string, AxisCandidate>();

  for (const group of screenGroups(screens)) {
    const groupScreens = [group.base, ...group.states];
    const baseBars = findAll(
      group.base.root,
      (node) => roleOf(node) === "tablist",
    );
    baseBars.forEach((baseBar, barIndex) => {
      const label =
        baseBar.node.attributes?.["aria-label"]?.trim() ||
        baseBar.node.id ||
        `Tabs${barIndex + 1}`;
      const axisBase = slug(label) || `tabs-${barIndex + 1}`;

      // Barra correspondente em cada tela do grupo: mesmo
      // aria-label/id, ou mesma posicao entre tablists.
      const barIn = (screen: Screen): Found | null => {
        const bars = findAll(screen.root, (node) => roleOf(node) === "tablist");
        return (
          bars.find(
            (bar) =>
              (bar.node.attributes?.["aria-label"]?.trim() || bar.node.id) ===
              label,
          ) ??
          bars[barIndex] ??
          null
        );
      };

      const perScreen = groupScreens
        .map((screen) => {
          const bar = barIn(screen);
          if (!bar) return null;
          const tabs = tabsOf(bar.node);
          if (tabs.length < 2) return null;
          const panels = panelsFor(screen, bar, tabs);
          const panelValues = new Set(panels.map(panelValue));
          const selected = selectedTab(bar.node);
          // Bundle capturado antes de aria-selected entrar na
          // captura: o painel visivel diz o valor selecionado
          // (diff de visibilidade, generico).
          const visiblePanel = panels.find((panel) => panel.hidden !== true);
          const value = selected
            ? tabValue(selected, panelValues)
            : visiblePanel
              ? panelValue(visiblePanel)
              : null;
          return { screen, bar, tabs, panels, panelValues, value };
        })
        .filter((entry) => entry !== null);
      if (perScreen.length < 2) return;

      const allValues: string[] = [];
      const labelByValue = new Map<string, string>();
      for (const entry of perScreen) {
        const allPanelValues = new Set(
          perScreen.flatMap((item) => [...item.panelValues]),
        );
        for (const tab of entry.tabs) {
          const value = tabValue(tab, allPanelValues);
          if (value && !allValues.includes(value)) {
            allValues.push(value);
            labelByValue.set(value, textOf(tab));
          }
        }
      }
      const selectedValues = new Set(
        perScreen.map((entry) => entry.value).filter((value) => value),
      );
      // Sem diff de selecao entre estados: nenhum eixo. Variante
      // so do valor selecionado observado em tela: aba nunca
      // capturada nao ganha variante inventada.
      const values = allValues.filter((value) => selectedValues.has(value));
      if (values.length < 2) return;
      // Radix monta so o painel ativo: um por tela, valores
      // distintos entre estados provam o eixo. Sem painel
      // semantico, regiao de conteudo por diff (no reutilizado).
      const distinctPanels = new Set(
        perScreen.flatMap((entry) => [...entry.panelValues]),
      );
      const region =
        distinctPanels.size < 2 ? contentRegionFor(perScreen) : null;
      if (distinctPanels.size < 2 && !region) return;
      // Identidade do eixo e estrutural, nao o label: aria-label
      // traduzido (Arquivos/Files) e o mesmo widget, nao dois.
      const barPath = [...baseBar.ancestors, baseBar.node]
        .map(
          (node) =>
            `${node.tag}${node.id ? `#${node.id}` : ""}.${node.classes.join(".")}`,
        )
        .join(">");
      const axisKey = `${group.base.route}|${barPath}|${allValues.join(",")}`;
      const axisTaken = [...draftsByAxis.entries()].some(
        ([key, candidate]) =>
          key !== axisKey && candidate.pair[0]?.stateAxis === axisBase,
      );
      const axis = axisTaken ? `${axisBase}-${barIndex + 1}` : axisBase;
      const baseName = pascal(label) || "Tabs";
      const barVariants = values.map((value) => {
        const entry =
          perScreen.find(
            (item) =>
              item.value === value &&
              item.bar.ancestors.every((ancestor) => ancestor.hidden !== true),
          ) ?? perScreen.find((item) => item.value === value);
        return {
          name: value,
          ...(labelByValue.get(value)
            ? { label: labelByValue.get(value) as string }
            : {}),
          model: clone((entry as NonNullable<typeof entry>).bar.node),
          source: (entry as NonNullable<typeof entry>).bar.node,
          ...(entry?.screen.state ? { state: entry.screen.state } : {}),
        };
      });
      const panelVariants = values.map((value) => {
        let model: CaptureNode | null = null;
        let source: CaptureNode | undefined;
        let state: string | undefined;
        if (region) {
          const entry = perScreen.find(
            (item) =>
              item.value === value &&
              item.bar.ancestors.every((ancestor) => ancestor.hidden !== true),
          );
          const node = entry ? regionNode(entry.bar, region) : null;
          if (node) {
            model = clone(node);
            model.hidden = false;
            source = node;
            state = entry?.screen.state;
          }
        }
        for (const entry of perScreen) {
          const panel = entry.panels.find(
            (candidate) => panelValue(candidate) === value,
          );
          if (panel && panel.hidden !== true) {
            model = clone(panel);
            source = panel;
            state = entry.screen.state;
            break;
          }
        }
        if (!model) {
          for (const entry of perScreen) {
            const panel = entry.panels.find(
              (candidate) => panelValue(candidate) === value,
            );
            if (panel) {
              model = clone(panel);
              model.hidden = false;
              source = panel;
              state = entry.screen.state;
              break;
            }
          }
        }
        return {
          name: value,
          ...(labelByValue.get(value)
            ? { label: labelByValue.get(value) as string }
            : {}),
          model: model as CaptureNode,
          ...(source ? { source } : {}),
          ...(state ? { state } : {}),
        };
      });
      if (panelVariants.some((variant) => !variant.model)) return;

      const barNodes: CaptureNode[] = [];
      const panelNodes: CaptureNode[] = [];
      for (const screen of screens) {
        // Nos do draft sao os do breakpoint do modelo: simbolo de
        // um tamanho nao instancia em outro (geometria difere) e
        // o painel nascia inline sem clique naquele frame.
        if (
          screen.route !== group.base.route ||
          breakpointOf(screen) !== group.breakpoint
        )
          continue;
        const bars = findAll(screen.root, (node) => roleOf(node) === "tablist");
        const bar =
          bars.find(
            (candidate) =>
              (candidate.node.attributes?.["aria-label"]?.trim() ||
                candidate.node.id) === label,
          ) ?? bars[barIndex];
        if (!bar) continue;
        barNodes.push(bar.node);
        const tabs = tabsOf(bar.node);
        if (region) {
          const node = regionNode(bar, region);
          if (node) panelNodes.push(node);
        } else {
          panelNodes.push(...panelsFor(screen, bar, tabs));
        }
      }

      const pair: StateComponentDraft[] = [
        {
          name: `${baseName}Tabs`,
          nameProvenance: `role=tablist "${label}" com diff de selecao entre estados`,
          componentKind: "tab-bar",
          stateAxis: axis,
          variantModels: barVariants,
          model: (barVariants[0] as (typeof barVariants)[number]).model,
          occurrences: barNodes.length,
          nodes: barNodes,
          modelTheme: group.dark ? "dark" : "light",
        },
        {
          name: `${baseName}Panels`,
          nameProvenance: `paineis do tablist "${label}" com visibilidade girando entre estados`,
          componentKind: "tab-panels",
          stateAxis: axis,
          variantModels: panelVariants,
          model: (panelVariants[0] as (typeof panelVariants)[number]).model,
          occurrences: panelNodes.length,
          nodes: panelNodes,
          modelTheme: group.dark ? "dark" : "light",
        },
      ];
      const candidateKey = `${axisKey}|${group.breakpoint}`;
      const existing = draftsByAxis.get(candidateKey);
      if (
        !existing ||
        values.length > (existing.pair[0]?.variantModels.length ?? 0)
      )
        draftsByAxis.set(candidateKey, {
          pair,
          baseKey: axisKey,
          breakpoint: group.breakpoint,
          width: group.width,
        });
    });
  }
  // Mesmo eixo em varios breakpoints: representante (maior) fica
  // com nome/eixo base; breakpoint cuja geometria difere ganha
  // set proprio sufixado (instancia fiel por tamanho, composto
  // clicavel em cada frame); geometria igual funde os nos no
  // representante, sem set duplicado.
  const byBase = new Map<string, AxisCandidate[]>();
  for (const candidate of draftsByAxis.values()) {
    const group = byBase.get(candidate.baseKey) ?? [];
    group.push(candidate);
    byBase.set(candidate.baseKey, group);
  }
  const geometryDiffers = (
    a: StateComponentDraft[],
    b: StateComponentDraft[],
  ): boolean =>
    a.some((draft, draftIndex) =>
      draft.variantModels.some((variant, variantIndex) => {
        const other = b[draftIndex]?.variantModels[variantIndex]?.model.rect;
        const rect = variant.model.rect;
        if (!rect || !other) return false;
        return (
          Math.abs(rect.width - other.width) > 8 ||
          Math.abs(rect.height - other.height) > 8
        );
      }),
    );
  const out: StateComponentDraft[] = [];
  for (const candidates of byBase.values()) {
    const sorted = [...candidates].sort((a, b) => b.width - a.width);
    const representative = sorted[0] as AxisCandidate;
    out.push(...representative.pair);
    for (const candidate of sorted.slice(1)) {
      if (!geometryDiffers(candidate.pair, representative.pair)) {
        candidate.pair.forEach((draft, index) => {
          const target = representative.pair[index] as StateComponentDraft;
          for (const node of draft.nodes)
            if (!target.nodes.includes(node)) target.nodes.push(node);
          target.occurrences = target.nodes.length;
        });
        continue;
      }
      const suffix = pascal(candidate.breakpoint);
      for (const draft of candidate.pair) {
        draft.name = draft.name.replace(/(Tabs|Panels)$/, `${suffix}$1`);
        draft.stateAxis = `${draft.stateAxis}-${slug(candidate.breakpoint)}`;
        draft.nameProvenance = `${draft.nameProvenance}; set proprio do breakpoint ${candidate.breakpoint} (geometria difere do representante)`;
      }
      out.push(...candidate.pair);
    }
  }
  return out;
}

export type { ComponentModel };
