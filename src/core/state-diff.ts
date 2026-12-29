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
  variantModels: { name: string; model: CaptureNode; state?: string }[];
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
    if (shallow.length >= 1) return shallow;
    if (ancestor.tag === "section" || ancestor.tag === "main") break;
  }
  return [];
}

function breakpointOf(screen: Screen): string {
  return screen.size.name.split("·")[0] ?? screen.size.name;
}

interface ScreenGroup {
  key: string;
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
  const drafts: StateComponentDraft[] = [];
  const seenAxes = new Set<string>();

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
      const axis = slug(label) || `tabs-${barIndex + 1}`;
      if (seenAxes.has(axis)) return;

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
          const visiblePanel = panels.find(
            (panel) => panel.hidden !== true,
          );
          const value = selected
            ? tabValue(selected, panelValues)
            : visiblePanel
              ? panelValue(visiblePanel)
              : null;
          return { screen, bar, tabs, panels, panelValues, value };
        })
        .filter((entry) => entry !== null);
      if (perScreen.length < 2) return;

      const values: string[] = [];
      for (const entry of perScreen) {
        const allPanelValues = new Set(
          perScreen.flatMap((item) => [...item.panelValues]),
        );
        for (const tab of entry.tabs) {
          const value = tabValue(tab, allPanelValues);
          if (value && !values.includes(value)) values.push(value);
        }
      }
      const selectedValues = new Set(
        perScreen.map((entry) => entry.value).filter((value) => value),
      );
      // Sem diff de selecao entre estados: nenhum eixo.
      if (values.length < 2 || selectedValues.size < 2) return;
      // Radix monta so o painel ativo: um por tela, valores
      // distintos entre estados provam o eixo.
      const distinctPanels = new Set(
        perScreen.flatMap((entry) => [...entry.panelValues]),
      );
      if (distinctPanels.size < 2) return;

      seenAxes.add(axis);
      const baseName = pascal(label) || "Tabs";
      const barVariants = values.map((value) => {
        const entry =
          perScreen.find((item) => item.value === value) ?? perScreen[0];
        return {
          name: value,
          model: clone((entry as NonNullable<typeof entry>).bar.node),
          ...(entry?.screen.state ? { state: entry.screen.state } : {}),
        };
      });
      const panelVariants = values.map((value) => {
        let model: CaptureNode | null = null;
        let state: string | undefined;
        for (const entry of perScreen) {
          const panel = entry.panels.find(
            (candidate) => panelValue(candidate) === value,
          );
          if (panel && panel.hidden !== true) {
            model = clone(panel);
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
              state = entry.screen.state;
              break;
            }
          }
        }
        return {
          name: value,
          model: model as CaptureNode,
          ...(state ? { state } : {}),
        };
      });
      if (panelVariants.some((variant) => !variant.model)) return;

      const barNodes: CaptureNode[] = [];
      const panelNodes: CaptureNode[] = [];
      for (const screen of screens) {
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
        panelNodes.push(...panelsFor(screen, bar, tabs));
      }

      drafts.push(
        {
          name: `${baseName}Tabs`,
          nameProvenance: `role=tablist "${label}" com diff de selecao entre estados`,
          componentKind: "tab-bar",
          stateAxis: axis,
          variantModels: barVariants,
          model: (barVariants[0] as (typeof barVariants)[number]).model,
          occurrences: barNodes.length,
          nodes: barNodes,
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
        },
      );
    });
    // Um grupo representativo basta pros eixos; outros breakpoints
    // projetam por identidade nos nos marcados.
    if (drafts.length > 0) break;
  }
  return drafts;
}

export type { ComponentModel };
