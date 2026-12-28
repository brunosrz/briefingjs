// Emissao .fig do plano componentes-primeiro: schema completo o
// bastante pra variant set, reaction e binding de texto, sem login
// Figma. Ids conferidos na fonte publica do schema kiwi extraido
// (grida fig.kiwi, Apache-2.0) e validados contra ids ja conhecidos
// do repo (effects=43, dashPattern=13, symbolData=113...).
import { describe, expect, test } from "bun:test";
import { planApi, playgroundTabs, siteFixture } from "./helpers/contract.mjs";

const { planGeneration } = await planApi();

async function loadPlanFig() {
  try {
    return await import("../src/emit/plan-fig.ts");
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND") return null;
    throw error;
  }
}

function requireGenerate(mod) {
  if (typeof mod?.generatePlanFig !== "function") {
    throw new Error(
      "vermelho TDD: contrato ausente emit.generatePlanFig (emissao do plano ainda nao implementada)",
    );
  }
  return mod.generatePlanFig;
}

async function emitFixture() {
  const generatePlanFig = requireGenerate(await loadPlanFig());
  const { readFig } = await import("../src/emit/fig-file.ts");
  const plan = planGeneration()(siteFixture());
  const bytes = generatePlanFig(plan);
  const { mensagem, schema } = readFig(bytes, "Message");
  return { bytes, mensagem, schema, plan };
}

function nodesOf(mensagem) {
  return mensagem.nodeChanges;
}

describe("emissao .fig do plano componentes-primeiro", () => {
  test("schema descoberto: readFig devolve o schema embutido", async () => {
    const { schema } = await emitFixture();
    const nodeChange = schema.definitions.find(
      (definition) => definition.name === "NodeChange",
    );
    const fieldIds = new Map(
      nodeChange.fields.map((field) => [field.name, field.value]),
    );
    // Ids do formato real (grida fig.kiwi): sem eles nao ha variant
    // set, reaction nem binding de texto.
    expect(fieldIds.get("isStateGroup")).toBe(225);
    expect(fieldIds.get("prototypeInteractions")).toBe(226);
    expect(fieldIds.get("stateGroupPropertyValueOrders")).toBe(238);
    expect(fieldIds.get("componentPropDefs")).toBe(266);
    expect(fieldIds.get("componentPropRefs")).toBe(267);
    expect(fieldIds.get("componentPropAssignments")).toBe(268);
    expect(fieldIds.get("variableConsumptionMap")).toBe(307);
    expect(fieldIds.get("variantPropSpecs")).toBe(483);
  });

  test("so 3 paginas de rota (mobile/tablet/pc), tema/idioma/aba nao geram pagina", async () => {
    const { mensagem } = await emitFixture();
    const canvases = nodesOf(mensagem).filter(
      (node) => node.type === "CANVAS" && !node.internalOnly,
    );
    const routePages = canvases.filter((node) =>
      ["mobile", "tablet", "pc"].includes(node.name),
    );
    expect(routePages.map((node) => node.name).sort()).toEqual([
      "mobile",
      "pc",
      "tablet",
    ]);
  });

  test("Playground vira component set com variante por aba e identidade de camada", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const stateGroup = nodes.find(
      (node) => node.isStateGroup && node.name === "Playground",
    );
    expect(stateGroup).toBeDefined();
    expect(stateGroup.componentPropDefs).toHaveLength(1);
    expect(stateGroup.componentPropDefs[0].name).toBe("tab");
    expect(stateGroup.componentPropDefs[0].type).toBe("VARIANT");
    expect(stateGroup.stateGroupPropertyValueOrders[0].values).toContain(
      "editor",
    );
    const variants = nodes.filter(
      (node) =>
        node.type === "SYMBOL" &&
        node.parentIndex.guid.localID === stateGroup.guid.localID,
    );
    expect(variants.length).toBe(6);
    for (const variant of variants) {
      expect(variant.variantPropSpecs).toHaveLength(1);
      expect(variant.variantPropSpecs[0].propDefId).toEqual(
        stateGroup.componentPropDefs[0].id,
      );
      const layers = nodes
        .filter(
          (node) => node.parentIndex?.guid.localID === variant.guid.localID,
        )
        .map((node) => node.name)
        .sort();
      expect(layers).toEqual([
        "playground/panel",
        "playground/root",
        "playground/tabs",
      ]);
    }
  });

  test("instancia na pagina aponta pro simbolo da variante com assignment", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const instances = nodes.filter((node) => node.type === "INSTANCE");
    expect(instances.length).toBeGreaterThan(0);
    const playground = instances.find(
      (node) => node.componentPropAssignments?.length,
    );
    expect(playground).toBeDefined();
    expect(playground.symbolData.symbolID).toBeDefined();
    expect(
      playground.componentPropAssignments[0].value.textValue.characters,
    ).toBeDefined();
  });

  test("troca de aba vira reaction Smart Animate com duracao/easing do codigo", async () => {
    const { mensagem } = await emitFixture();
    const actions = nodesOf(mensagem).flatMap(
      (node) => node.prototypeInteractions ?? [],
    );
    const smart = actions
      .flatMap((interaction) => interaction.actions)
      .find((action) => action.transitionType === "SMART_ANIMATE");
    expect(smart).toBeDefined();
    expect(smart.transitionShouldSmartAnimate).toBe(true);
    expect(smart.transitionDuration).toBeGreaterThan(0);
    expect(smart.easingType).toBeDefined();
    expect(smart.navigationType).toBe("SWAP_STATE");
    expect(smart.transitionNodeID).toBeDefined();
  });

  test("tema/idioma viram reaction set-variable-mode nas colecoes certas", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const collections = nodes.filter((node) => node.type === "VARIABLE_SET");
    expect(collections.map((node) => node.name).sort()).toEqual([
      "locale",
      "palette",
    ]);
    const modeActions = nodes
      .flatMap((node) => node.prototypeInteractions ?? [])
      .flatMap((interaction) => interaction.actions)
      .filter((action) => action.connectionType === "SET_VARIABLE_MODE");
    expect(modeActions.length).toBeGreaterThanOrEqual(2);
    for (const action of modeActions) {
      expect(action.targetVariableSetID.guid).toBeDefined();
      expect(action.targetVariableModeID).toBeDefined();
    }
  });

  test("texto ligado a variavel STRING da colecao locale", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const stringVariables = nodes.filter(
      (node) =>
        node.type === "VARIABLE" && node.variableResolvedType === "STRING",
    );
    expect(stringVariables.length).toBeGreaterThan(0);
    const bound = nodes.filter(
      (node) => node.variableConsumptionMap?.entries?.length,
    );
    expect(bound.length).toBeGreaterThan(0);
    const entry = bound[0].variableConsumptionMap.entries[0];
    expect(entry.variableField).toBe("TEXT_DATA");
    expect(entry.variableData.value.alias.guid).toBeDefined();
    expect(entry.variableData.resolvedDataType).toBe("STRING");
  });

  // Regressao da prova no Figma real (2026-12-28): importou, mas
  // renderizou colapsado/invisivel, tabs sem filhos nem interacao e
  // 4 set-variable-mode conflitantes no clique do quadro inteiro.
  test("geometria visivel: frame/simbolo/instancia com tamanho, fill e fillGeometry", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const drawable = nodes.filter((node) =>
      [
        "FRAME",
        "SYMBOL",
        "INSTANCE",
        "RECTANGLE",
        "ROUNDED_RECTANGLE",
      ].includes(node.type),
    );
    expect(drawable.length).toBeGreaterThan(0);
    for (const node of drawable) {
      expect(node.visible).toBe(true);
      expect(node.opacity).toBeGreaterThan(0);
      expect(node.size.x).toBeGreaterThan(0);
      expect(node.size.y).toBeGreaterThan(0);
      expect(node.fillPaints?.length).toBeGreaterThan(0);
      expect(node.fillGeometry?.length).toBeGreaterThan(0);
    }
    const texts = nodes.filter((node) => node.type === "TEXT");
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(text.size.x).toBeGreaterThan(0);
      expect(text.size.y).toBeGreaterThan(0);
      expect(text.textData.characters.length).toBeGreaterThan(0);
      expect(text.fontName.family.length).toBeGreaterThan(0);
      expect(text.fillPaints?.length).toBeGreaterThan(0);
    }
    // Conteudo dentro do frame da pagina, nunca vazando pra baixo.
    const pageFrames = nodes.filter(
      (node) => node.type === "FRAME" && node.name === "/",
    );
    expect(pageFrames).toHaveLength(3);
    for (const frame of pageFrames) {
      const children = nodes.filter(
        (node) => node.parentIndex?.guid.localID === frame.guid.localID,
      );
      expect(children.length).toBeGreaterThan(0);
      for (const child of children) {
        expect(child.transform.m12 + child.size.y).toBeLessThanOrEqual(
          frame.size.y,
        );
        expect(child.transform.m02 + child.size.x).toBeLessThanOrEqual(
          frame.size.x,
        );
      }
    }
    // Variantes dentro do component set, nao fora dele.
    const set = nodes.find((node) => node.isStateGroup);
    const variants = nodes.filter(
      (node) => node.parentIndex?.guid.localID === set.guid.localID,
    );
    for (const variant of variants) {
      expect(variant.transform.m02 + variant.size.x).toBeLessThanOrEqual(
        set.size.x,
      );
      expect(variant.transform.m12 + variant.size.y).toBeLessThanOrEqual(
        set.size.y,
      );
    }
  });

  test("tabs com filhos: cada aba e no clicavel com texto, painel com conteudo", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const tabsLayers = nodes.filter((node) => node.name === "playground/tabs");
    expect(tabsLayers.length).toBe(6);
    for (const tabs of tabsLayers) {
      const tabsChildren = nodes.filter(
        (node) => node.parentIndex?.guid.localID === tabs.guid.localID,
      );
      expect(tabsChildren.map((node) => node.name).sort()).toEqual(
        playgroundTabs.map((tab) => `tab/${tab}`).sort(),
      );
      for (const tab of tabsChildren) {
        const label = nodes.find(
          (node) =>
            node.parentIndex?.guid.localID === tab.guid.localID &&
            node.type === "TEXT",
        );
        expect(label).toBeDefined();
        expect(label.textData.characters.length).toBeGreaterThan(0);
      }
    }
    const panels = nodes.filter((node) => node.name === "playground/panel");
    for (const panel of panels) {
      const children = nodes.filter(
        (node) => node.parentIndex?.guid.localID === panel.guid.localID,
      );
      expect(children.length).toBeGreaterThan(0);
    }
  });

  test("dono de cada reaction: aba troca variante, controles separados trocam mode", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const owners = nodes.filter((node) => node.prototypeInteractions?.length);
    expect(owners.length).toBeGreaterThan(0);
    // Nada de interaction no quadro/pagina/canvas: clique no fundo
    // nao pode disparar tema+idioma conflitantes.
    for (const owner of owners) {
      expect(owner.type).not.toBe("CANVAS");
      expect(owner.name).not.toBe("/");
      // Um dono, um gatilho, uma acao: sem actions conflitantes.
      expect(owner.prototypeInteractions).toHaveLength(1);
      expect(owner.prototypeInteractions[0].actions).toHaveLength(1);
    }
    const smartOwners = owners.filter((node) =>
      node.prototypeInteractions[0].actions.some(
        (action) => action.transitionType === "SMART_ANIMATE",
      ),
    );
    expect(smartOwners.length).toBeGreaterThan(0);
    for (const owner of smartOwners) expect(owner.name).toStartWith("tab/");
    const modeOwners = owners.filter((node) =>
      node.prototypeInteractions[0].actions.some(
        (action) => action.connectionType === "SET_VARIABLE_MODE",
      ),
    );
    // Tema e idioma em controles separados, um por mode.
    expect([...new Set(modeOwners.map((node) => node.name))].sort()).toEqual([
      "control/locale-en",
      "control/locale-pt-BR",
      "control/theme-dark",
      "control/theme-light",
    ]);
    const ownerGuids = new Set(owners.map((node) => node.guid.localID));
    expect(ownerGuids.size).toBe(owners.length);
  });

  test("negativo: plano invalido nao emite .fig", async () => {
    const generatePlanFig = requireGenerate(await loadPlanFig());
    const plan = planGeneration()(siteFixture());
    plan.pages.push({ breakpoint: "mobile", instances: [] });
    expect(() => generatePlanFig(plan)).toThrow();
  });
});
