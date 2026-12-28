// Plano de geracao componentes-primeiro: variaveis/modes da paleta e
// do idioma, componentes com variantes, interacoes do codigo e so 3
// paginas por rota. O validador reprova o modelo antigo replantado
// (cor solta, pagina por tema/idioma/estado, camada renomeada).

import type {
  GenerationPlan,
  Interaction,
  PageBreakpoint,
  PlanComponent,
  PlanFailure,
  PlanVerdict,
  SiteInput,
  VariableCollection,
} from "../vtypes/components-first.js";

const PAGE_BREAKPOINTS: PageBreakpoint[] = ["mobile", "tablet", "pc"];
const GENERIC_COMPONENT_NAMES = new Set([
  "Div",
  "Span",
  "Li",
  "Link",
  "Campo",
  "Svg",
  "H2",
  "P",
  "A",
]);
// Aba do Playground que hospeda lib pesada: componente aninhado
// instanciado na variante, nunca duplicado por variante.
const NESTED_BY_VARIANT: { [variant: string]: string } = {
  editor: "monaco",
  terminal: "xterm",
};

function paletteCollection(site: SiteInput): VariableCollection {
  return {
    name: "palette",
    modes: [...site.themes],
    variables: site.tokens
      .filter((token) => token.origin !== "library")
      .map((token) => {
        const values: { [mode: string]: string } = {};
        if (token.light !== undefined) values.light = token.light;
        if (token.dark !== undefined) values.dark = token.dark;
        return { name: token.name, values };
      }),
  };
}

function localeCollection(site: SiteInput): VariableCollection {
  return {
    name: "locale",
    modes: [...site.locales],
    variables: site.strings.map((entry) => ({
      name: entry.key,
      values: { ...entry.values },
    })),
  };
}

function planComponents(site: SiteInput): PlanComponent[] {
  const components: PlanComponent[] = site.components.map((component) => ({
    name: component.name,
    properties:
      component.variants.length > 1
        ? [
            {
              name: component.name === "Playground" ? "tab" : "variant",
              type: "variant" as const,
            },
          ]
        : [],
    variants: component.variants.map((variant) => ({
      name: variant.name,
      layers: [...variant.layers],
      ...(variant.height !== undefined ? { height: variant.height } : {}),
    })),
  }));
  const nestedKinds = new Set<string>();
  for (const component of site.components) {
    for (const variant of component.variants) {
      const kind = NESTED_BY_VARIANT[variant.name];
      if (kind !== undefined) nestedKinds.add(kind);
    }
  }
  for (const kind of nestedKinds) {
    components.push({
      name: kind,
      kind,
      nested: true,
      properties: [],
      variants: [{ name: "default", layers: [`${kind}/root`] }],
    });
  }
  return components;
}

function planInteractions(site: SiteInput): Interaction[] {
  const interactions: Interaction[] = site.animations.map((animation) => ({
    type: "change-variant",
    name: animation.name,
    trigger: animation.trigger,
    from: animation.from,
    to: animation.to,
    animation: "smart-animate",
    ...(animation.durationMs !== undefined
      ? { durationMs: animation.durationMs }
      : {}),
    ...(animation.easing !== undefined ? { easing: animation.easing } : {}),
    ...(animation.easing === "spring"
      ? {
          limitation:
            "spring do codigo aproximado por curva no Smart Animate; " +
            "fisica da mola nao existe no Figma",
        }
      : {}),
  }));
  interactions.push(
    {
      type: "set-variable-mode",
      name: "theme-switch",
      collection: "palette",
      modes: [...site.themes],
    },
    {
      type: "set-variable-mode",
      name: "locale-switch",
      collection: "locale",
      modes: [...site.locales],
    },
  );
  return interactions;
}

export function planGeneration(site: SiteInput): GenerationPlan {
  const components = planComponents(site);
  return {
    order: ["detect", "variables", "components", "interactions", "pages"],
    route: site.route,
    variables: [paletteCollection(site), localeCollection(site)],
    components,
    interactions: planInteractions(site),
    pages: PAGE_BREAKPOINTS.map((breakpoint) => ({
      breakpoint,
      instances: site.components.map((component) => ({
        component: component.name,
      })),
    })),
    nodes: site.nodes.map((node) => ({ ...node })),
    surfaces: (site.surfaces ?? []).map((surface) => ({ ...surface })),
  };
}

function sameLayers(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((layer, i) => layer === b[i]);
}

export function validateGenerationPlan(plan: GenerationPlan): PlanVerdict {
  const failures: PlanFailure[] = [];
  const fail = (gate: string, message: string): void => {
    failures.push({ gate, message });
  };

  for (const collection of plan.variables) {
    for (const variable of collection.variables) {
      for (const mode of collection.modes) {
        if (variable.values[mode] === undefined) {
          fail(
            collection.name === "palette" ? "variable.mode" : "variable.locale",
            `${variable.name} sem valor no mode ${mode}`,
          );
        }
      }
    }
  }

  let layerIdentityBroken = false;
  for (const component of plan.components) {
    if (GENERIC_COMPONENT_NAMES.has(component.name)) {
      fail(
        "component.name",
        `${component.name} e nome generico, nao identidade de componente`,
      );
    }
    if (component.variants.length === 0) {
      fail("component.variant", `${component.name} sem variante default`);
      continue;
    }
    const first = component.variants[0];
    if (first === undefined) continue;
    for (const variant of component.variants.slice(1)) {
      if (!sameLayers(first.layers, variant.layers)) {
        layerIdentityBroken = true;
        fail(
          "variant.layer-identity",
          `${component.name}/${variant.name} renomeia camada da variante ${first.name}`,
        );
      }
      if (
        first.height !== undefined &&
        variant.height !== undefined &&
        variant.height !== first.height
      ) {
        fail(
          "layout.section-height",
          `${component.name}/${variant.name} muda a altura da secao (${first.height} -> ${variant.height}) e empurra a pagina`,
        );
      }
    }
  }

  for (const interaction of plan.interactions) {
    if (interaction.type !== "change-variant") continue;
    if (interaction.durationMs === undefined || !interaction.easing) {
      fail(
        "animation.timing",
        `${interaction.name} sem duracao/easing capturados do codigo`,
      );
    }
    if (layerIdentityBroken) {
      fail(
        "animation.smart-animate",
        `${interaction.name} promete Smart Animate sem identidade de camada entre variantes`,
      );
    }
  }

  if (plan.pages.length !== PAGE_BREAKPOINTS.length) {
    fail(
      "pages.only-breakpoints",
      `${plan.pages.length} paginas; o modelo gera so 3 (mobile, tablet, pc)`,
    );
  }
  for (const page of plan.pages) {
    if (
      page.axis !== undefined ||
      !PAGE_BREAKPOINTS.includes(page.breakpoint)
    ) {
      fail(
        "pages.only-breakpoints",
        `pagina gerada por ${page.axis ?? page.breakpoint}; so breakpoint separa pagina`,
      );
    }
    for (const entry of page.overflow ?? []) {
      if (entry.clipped) {
        fail(
          "page.overflow",
          `${entry.node} cortado na pagina ${page.breakpoint}`,
        );
      }
    }
  }

  for (const node of plan.nodes) {
    for (const fill of node.fills ?? []) {
      if (fill.color !== undefined || !fill.variable) {
        fail(
          "variable.color",
          `${node.name} tem cor literal fora de variavel da paleta`,
        );
      }
    }
    if (
      node.text?.stringKey !== undefined &&
      node.layout?.mode === "fixed" &&
      node.layout.overflow === "hidden"
    ) {
      fail(
        "locale.overflow",
        `${node.name} em caixa fixa com overflow hidden estoura no outro idioma`,
      );
    }
    if (
      node.text !== undefined &&
      (node.text.overlap === true ||
        ((node.text.lines?.length ?? 0) > 1 && (node.text.lineHeight ?? 1) < 1))
    ) {
      fail("text.overlap", `${node.name} tem linhas de texto sobrepostas`);
    }
    if (node.overlay?.openByDefault === true) {
      fail(
        "node.overlay",
        `${node.name} aberto por padrao sobrepoe ${node.overlay.covers}`,
      );
    }
    if ((node.flattenedFrom?.length ?? 0) > 1) {
      fail(
        "node.flattened",
        `${node.name} achata subarvore estruturada em texto`,
      );
    }
  }

  for (const surface of plan.surfaces) {
    const other = surface.kind === "graph" ? "chart" : "graph";
    if (
      (surface.kind === "graph" || surface.kind === "chart") &&
      surface.raster.includes(other)
    ) {
      fail(
        "surface.raster",
        `${surface.kind} recebeu raster de ${other} (${surface.raster})`,
      );
    }
  }

  return { ok: failures.length === 0, failures };
}
