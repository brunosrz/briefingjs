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
    expect(fieldIds.get("parameterConsumptionMap")).toBe(445);
    expect(fieldIds.get("variantPropSpecs")).toBe(483);
    expect(fieldIds.get("prototypeStartingPoint")).toBe(249);
    expect(fieldIds.get("prototypeStartNodeID")).toBe(140);
  });

  test("pagina unica: componentes e frames mobile/tablet/pc nela, organizados", async () => {
    const { mensagem, plan } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const canvases = nodes.filter(
      (node) => node.type === "CANVAS" && !node.internalOnly,
    );
    // Bruno, 2026-12-28: uma pagina so, tudo nela. components/
    // mobile/tablet/pc como 4 paginas reprova aqui.
    expect(canvases).toHaveLength(1);
    const page = canvases[0];
    expect(page.name).toBe(plan.page.name);
    const onPage = (node) =>
      node.parentIndex?.guid.localID === page.guid.localID;
    const children = nodes.filter(onPage);
    // Areas rotuladas de componentes e de frames na mesma pagina.
    const labels = children
      .filter((node) => node.type === "TEXT")
      .map((node) => node.textData.characters);
    expect(labels).toContain("components");
    expect(labels).toContain("frames");
    // Component set mora na pagina unica, nao em pagina propria.
    const playground = nodes.find(
      (node) => node.isStateGroup && node.name === "Playground",
    );
    expect(onPage(playground)).toBe(true);
    // Frames mobile/tablet/pc lado a lado, sem sobreposicao, com
    // rotulo de breakpoint e instancias dentro.
    const frames = children.filter(
      (node) =>
        node.type === "FRAME" &&
        ["mobile", "tablet", "pc"].some((bp) => node.name.endsWith(bp)),
    );
    expect(frames.map((node) => node.name.split(" ").at(-1)).sort()).toEqual([
      "mobile",
      "pc",
      "tablet",
    ]);
    const boxes = frames
      .map((node) => ({
        name: node.name,
        x: node.transform.m02,
        y: node.transform.m12,
        w: node.size.x,
        h: node.size.y,
      }))
      .sort((a, b) => a.x - b.x);
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].x).toBeGreaterThanOrEqual(
        boxes[i - 1].x + boxes[i - 1].w,
      );
    }
    // Frames abaixo da area de componentes, sem cobrir o set.
    expect(Math.min(...boxes.map((box) => box.y))).toBeGreaterThan(
      playground.transform.m12 + playground.size.y,
    );
    for (const frame of frames) {
      const instances = nodes.filter(
        (node) =>
          node.type === "INSTANCE" &&
          node.parentIndex?.guid.localID === frame.guid.localID,
      );
      expect(instances.length).toBeGreaterThan(0);
    }
    // Flow starting point no frame pc (schema real:
    // prototypeStartingPoint=249, name/description/position) e
    // prototypeStartNodeID=140 na pagina apontando pra ele.
    const pc = frames.find((node) => node.name.endsWith("pc"));
    expect(pc.prototypeStartingPoint?.name).toBeTruthy();
    expect(page.prototypeStartNodeID).toEqual(pc.guid);
    // Mode Auto mantido: nenhuma ancora explicita na pagina.
    for (const node of nodes) {
      expect(node.variableModeBySetMap).toBeUndefined();
    }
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

  test("instancia aponta pro simbolo da variante, sem assignment", async () => {
    // Formato real: quem diz a variante e o symbolID; assignment
    // de texto pra definicao VARIANT nao existe e prendia a troca
    // de aba na apresentacao (Figma real 2026-12-28).
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const variants = nodes.filter((node) => node.variantPropSpecs?.length);
    expect(variants.length).toBeGreaterThan(0);
    const variantGuids = new Set(
      variants.map((node) => `${node.guid.sessionID}:${node.guid.localID}`),
    );
    const playground = nodes.find(
      (node) =>
        node.type === "INSTANCE" &&
        variantGuids.has(
          `${node.symbolData.symbolID.sessionID}:${node.symbolData.symbolID.localID}`,
        ),
    );
    expect(playground).toBeDefined();
    expect(playground.componentPropAssignments ?? []).toEqual([]);
    // Experimento nativo de 6 variantes (2026-12-28): instancia
    // carrega derivedSymbolData + layoutVersion 3 e versoes de
    // set/variantes sao distintas, nunca todos "1:1".
    expect(playground.derivedSymbolDataLayoutVersion).toBe(3);
    expect(playground.derivedSymbolData?.length).toBeGreaterThan(0);
    const byGuid = new Map(
      nodes.map((node) => [
        `${node.guid.sessionID}:${node.guid.localID}`,
        node,
      ]),
    );
    for (const entry of playground.derivedSymbolData) {
      const target = byGuid.get(
        `${entry.guidPath.guids[0].sessionID}:${entry.guidPath.guids[0].localID}`,
      );
      expect(target).toBeDefined();
      expect(entry.fillGeometry).toEqual(target.fillGeometry);
    }
    const set = nodes.find((node) => node.isStateGroup);
    const versions = new Set([
      set.version,
      ...variants.map((node) => node.sharedSymbolVersion),
    ]);
    expect(versions.size).toBe(variants.length + 1);
    const def = set.componentPropDefs[0];
    expect(def.sortPosition).toBe('"');
    expect(def.initialValue?.textValue).toBeUndefined();
    expect(def.preferredValues).toBeDefined();
    expect(def.varValue?.dataType).toBe("STRING");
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
    expect(smart.transitionShouldSmartAnimate).toBeUndefined();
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
      (node) => node.parameterConsumptionMap?.entries?.length,
    );
    expect(bound.length).toBeGreaterThan(0);
    const entry = bound[0].parameterConsumptionMap.entries[0];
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
      // Component set como o nativo: sem fill, stroke tracejado.
      if (node.isStateGroup) {
        expect(node.fillPaints ?? []).toHaveLength(0);
        expect(node.strokePaints?.length).toBeGreaterThan(0);
        expect(node.dashPattern).toEqual([10, 5]);
      } else {
        expect(node.fillPaints?.length).toBeGreaterThan(0);
      }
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
    // Conteudo dentro de cada frame da pagina unica, nunca vazando.
    const pageFrames = nodes.filter(
      (node) =>
        node.type === "FRAME" &&
        ["/ mobile", "/ tablet", "/ pc"].includes(node.name),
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
    // Variantes dentro do component set, nao fora dele. Wrap,
    // nao grid (Bruno, 2026-12-29): posicoes cabem 2 e depois
    // quebram, sem esticar altura de variante. O wrap mora nas
    // posicoes, como no set nativo: declarar stackMode no
    // state group matou o clique de aba no Figma real
    // (2026-12-29, camadas esmaecidas).
    const set = nodes.find((node) => node.isStateGroup);
    expect(set.stackMode).toBeUndefined();
    expect(set.stackWrap).toBeUndefined();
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

  // Regressao da segunda prova Figma real (2026-12-28): editor->
  // terminal trocou, mas graph/game a partir da variante terminal
  // nao, porque so a variante de origem tinha reaction.
  test("toda variante tem reaction em cada aba alvo diferente da ativa", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const set = nodes.find((node) => node.isStateGroup);
    const variants = nodes.filter(
      (node) =>
        node.type === "SYMBOL" &&
        node.parentIndex.guid.localID === set.guid.localID,
    );
    const symbolByVariant = new Map(
      variants.map((variant) => [
        variant.variantPropSpecs[0].value,
        variant.guid,
      ]),
    );
    for (const variant of variants) {
      const active = variant.variantPropSpecs[0].value;
      const tabsLayer = nodes.find(
        (node) =>
          node.name === "playground/tabs" &&
          node.parentIndex.guid.localID === variant.guid.localID,
      );
      const tabs = nodes.filter(
        (node) => node.parentIndex?.guid.localID === tabsLayer.guid.localID,
      );
      expect(tabs).toHaveLength(playgroundTabs.length);
      for (const tab of tabs) {
        const target = tab.name.replace("tab/", "");
        if (target === active) {
          expect(tab.prototypeInteractions ?? []).toHaveLength(0);
          continue;
        }
        expect(tab.prototypeInteractions).toHaveLength(1);
        const action = tab.prototypeInteractions[0].actions[0];
        expect(action.navigationType).toBe("SWAP_STATE");
        expect(action.transitionType).toBe("SMART_ANIMATE");
        expect(action.transitionShouldSmartAnimate).toBeUndefined();
        expect(action.transitionDuration).toBeGreaterThan(0);
        expect(action.easingType).toBeDefined();
        expect(action.transitionNodeID).toEqual(symbolByVariant.get(target));
      }
    }
  });

  // Regressao da segunda prova: controles theme/locale clicaveis
  // sem efeito visivel — colecao/mode existiam, mas as superficies
  // renderizadas nasciam com paint literal sem colorVar, entao
  // set-variable-mode nao recoloria nada.
  test("fills e textos renderizados ligados as variaveis palette/locale", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const variableByName = new Map(
      nodes
        .filter((node) => node.type === "VARIABLE")
        .map((node) => [node.name, node.guid]),
    );
    const boundTo = (node, variable) =>
      node.fillPaints?.some(
        (paint) =>
          paint.colorVar?.value?.alias?.guid?.localID ===
          variableByName.get(variable)?.localID,
      );
    // Superficies visiveis: paginas, controles, instancias,
    // variantes, camadas e abas — nenhuma com fill solto.
    // O set fica fora: nativo sem fill, so stroke tracejado.
    const surfaces = nodes.filter(
      (node) =>
        ["FRAME", "SYMBOL", "INSTANCE"].includes(node.type) &&
        !node.isStateGroup,
    );
    expect(surfaces.length).toBeGreaterThan(0);
    for (const surface of surfaces) {
      expect(
        surface.fillPaints?.some((paint) => paint.colorVar),
        `${surface.name} sem colorVar`,
      ).toBe(true);
    }
    for (const frame of nodes.filter((node) => node.name === "/"))
      expect(boundTo(frame, "color/bg")).toBe(true);
    for (const control of nodes.filter((node) =>
      node.name.startsWith("control/"),
    ))
      if (!control.name.endsWith("/label"))
        expect(boundTo(control, "color/accent")).toBe(true);
    // Texto renderizado: fill ligado a color/text em todo TEXT.
    const texts = nodes.filter((node) => node.type === "TEXT");
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(boundTo(text, "color/text")).toBe(true);
    // Texto do plano ligado a variavel locale certa, nao qualquer.
    const heroTexts = nodes.filter((node) => node.name === "hero/root/text");
    expect(heroTexts).toHaveLength(3);
    for (const hero of heroTexts) {
      const entry = hero.parameterConsumptionMap.entries[0];
      expect(entry.variableField).toBe("TEXT_DATA");
      // Nome emitido sanitizado (hero.title -> hero-title): ponto
      // nao e caractere de nome de variavel do Figma.
      expect(entry.variableData.value.alias.guid).toEqual(
        variableByName.get("hero-title"),
      );
    }
    // Regressao da terceira prova: theme dark/locale en sem efeito
    // na apresentacao. A doc oficial do Figma diz que a action
    // set-variable-mode muda o mode da PAGINA e so alcanca objetos
    // com mode Auto; mode explicito (variableModeBySetMap) num objeto
    // continua valendo pra ele e pros filhos, vencendo a action.
    // Ancorar todo no da pagina no primeiro mode (correcao da
    // segunda prova) era exatamente o que anulava o clique: pagina
    // do plano nasce Auto, sem ancora, e o mode inicial e o
    // primeiro mode da colecao (light/pt-BR).
    for (const node of nodes)
      expect(
        node.variableModeBySetMap,
        `${node.name} com mode explicito vence o set-variable-mode`,
      ).toBeUndefined();
    const sets = nodes.filter((node) => node.type === "VARIABLE_SET");
    expect(sets.map((set) => set.name).sort()).toEqual(["locale", "palette"]);
    for (const set of sets) {
      const modes = set.variableSetModes.map((mode) => mode.name);
      expect(modes).toEqual(
        set.name === "palette" ? ["light", "dark"] : ["pt-BR", "en"],
      );
      // Action de cada controle aponta pra colecao e pro mode
      // definidos (guid identico), nao pra id divergente.
      for (const mode of set.variableSetModes) {
        const actions = nodes.flatMap((node) =>
          (node.prototypeInteractions ?? []).flatMap(
            (interaction) => interaction.actions,
          ),
        );
        const matching = actions.filter(
          (action) =>
            action.connectionType === "SET_VARIABLE_MODE" &&
            action.targetVariableSetID.guid.localID === set.guid.localID &&
            action.targetVariableModeID.localID === mode.id.localID,
        );
        expect(matching.length).toBeGreaterThan(0);
      }
    }
  });

  // Regressao da segunda prova: abas estouravam/cortavam no mobile
  // (variante de 640px instanciada em 358px, markdown/pdf/game fora).
  test("barra de abas cabe no mobile sem cortar aba nem rotulo", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    const mobileFrame = nodes.find((node) => node.name === "/ mobile");
    const mobileInstances = nodes.filter(
      (node) =>
        node.type === "INSTANCE" &&
        node.parentIndex.guid.localID === mobileFrame.guid.localID,
    );
    expect(mobileInstances.length).toBeGreaterThan(0);
    for (const instance of mobileInstances)
      expect(instance.transform.m02 + instance.size.x).toBeLessThanOrEqual(
        mobileFrame.size.x,
      );
    const set = nodes.find((node) => node.isStateGroup);
    const variants = nodes.filter(
      (node) =>
        node.type === "SYMBOL" &&
        node.parentIndex.guid.localID === set.guid.localID,
    );
    for (const variant of variants) {
      // A variante cabe na largura util do mobile: instancia nao
      // encolhe filho absoluto, entao o desenho nasce responsivo.
      expect(variant.size.x).toBeLessThanOrEqual(mobileFrame.size.x - 32);
      const tabsLayer = nodes.find(
        (node) =>
          node.name === "playground/tabs" &&
          node.parentIndex.guid.localID === variant.guid.localID,
      );
      expect(tabsLayer.size.x).toBeLessThanOrEqual(variant.size.x);
      const tabs = nodes.filter(
        (node) => node.parentIndex?.guid.localID === tabsLayer.guid.localID,
      );
      expect(tabs.map((tab) => tab.name).sort()).toEqual(
        playgroundTabs.map((tab) => `tab/${tab}`).sort(),
      );
      for (const tab of tabs) {
        expect(tab.transform.m02 + tab.size.x).toBeLessThanOrEqual(
          tabsLayer.size.x,
        );
        expect(tab.transform.m12 + tab.size.y).toBeLessThanOrEqual(
          tabsLayer.size.y,
        );
        const label = nodes.find(
          (node) => node.parentIndex?.guid.localID === tab.guid.localID,
        );
        expect(label.transform.m02 + label.size.x).toBeLessThanOrEqual(
          tab.size.x,
        );
        // Rotulo cabe na aba: largura util compativel com o texto
        // no tamanho de fonte emitido (sem cortar markdown/game).
        expect(label.size.x).toBeGreaterThanOrEqual(
          label.textData.characters.length * label.fontSize * 0.55,
        );
      }
      const panel = nodes.find(
        (node) =>
          node.name === "playground/panel" &&
          node.parentIndex.guid.localID === variant.guid.localID,
      );
      expect(panel.transform.m12).toBeGreaterThanOrEqual(
        tabsLayer.transform.m12 + tabsLayer.size.y,
      );
      expect(panel.transform.m12 + panel.size.y).toBeLessThanOrEqual(
        variant.size.y,
      );
    }
  });

  test("posicao de irmao unica por pai e raiz como a emissao provada", async () => {
    const { mensagem } = await emitFixture();
    const nodes = nodesOf(mensagem);
    // Posicao duplicada entre irmaos (locale x color/bg na pagina
    // interna; componentes na pagina components) quebra o indice
    // fracionario que ordena os filhos na importacao.
    const seen = new Map();
    for (const node of nodes) {
      if (!node.parentIndex) continue;
      const key = `${node.parentIndex.guid.sessionID}:${node.parentIndex.guid.localID}|${node.parentIndex.position}`;
      expect(seen.get(key) ?? node.name).toBe(node.name);
      seen.set(key, node.name);
    }
    // DOCUMENT/CANVAS como rootFields da emissao antiga provada no
    // Figma real (2026-12-26): stroke CENTER/BEVEL, sem campos de
    // camada comum (locked/blendMode/constraints).
    for (const root of nodes.filter((node) =>
      ["DOCUMENT", "CANVAS"].includes(node.type),
    )) {
      expect(root.strokeAlign).toBe("CENTER");
      expect(root.strokeJoin).toBe("BEVEL");
      expect(root.locked).toBeUndefined();
      expect(root.blendMode).toBeUndefined();
      expect(root.horizontalConstraint).toBeUndefined();
    }
  });

  test("negativo: plano invalido nao emite .fig", async () => {
    const generatePlanFig = requireGenerate(await loadPlanFig());
    const plan = planGeneration()(siteFixture());
    plan.page.frames.push({ breakpoint: "mobile", instances: [] });
    expect(() => generatePlanFig(plan)).toThrow();
  });
});
