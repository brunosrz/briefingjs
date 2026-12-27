// Captura real (navegador): geometria/estilo que vazava no Figma —
// overflow auto descartado como default, oculto sem propagar pros
// filhos, menu aberto vazando pra tela base, texto de reserva de
// shadow DOM duplicado e fundo só no <html>.
//   bun test tests/capture-geometry.test.mjs
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureProduction, serveStaticDir } from "../src/builders/nitro.ts";
import { resolveCapture } from "../src/detect/detect.ts";

const HTML = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html { background: rgb(240, 244, 248); }
  body { margin: 0; font-family: sans-serif; }
  .nav-labs { position: relative; }
  #labs-menu { position: absolute; top: 40px; left: 0; width: 180px; background: #fff; }
  #labs-menu[hidden] { display: none; }
  .carrossel-trilho { display: flex; gap: 16px; overflow-x: auto; width: 400px; }
  .carrossel-item { flex: 0 0 340px; height: 80px; background: #dde; }
  .data-grade { display: grid; grid-auto-flow: row; justify-items: stretch;
    align-content: start; gap: 20px; }
  @media (min-width: 900px) { .data-grade { grid-template-columns: 300px 1fr; } }
  .tabela-wrap { overflow-x: auto; }
  .tabela-wrap table { width: 700px; }
  .rodape-inner { display: grid; grid-template-columns: auto 1fr auto; gap: 16px; }
  .nowrap { white-space: nowrap; }
  .invisivel { visibility: hidden; }
  .invisivel .reaparece { visibility: visible; }
  .layer { z-index: 1; opacity: 1; position: relative; }
  .alto { height: 1600px; }
</style></head><body>
  <header>
    <div class="nav-labs">
      <button id="labs-botao" type="button" aria-haspopup="true" aria-expanded="true">Labs</button>
      <div id="labs-menu">
        <a class="labs-item" href="#a">TanStack</a>
        <a class="labs-item" href="#b">HTML</a>
      </div>
    </div>
    <h1>Hero</h1>
  </header>
  <main>
    <div class="carrossel"><div class="carrossel-trilho" id="trilho">
      <article class="carrossel-item" data-briefing-clone="carrossel"><h3>clone antes</h3><p>copia</p></article>
      <article class="carrossel-item"><h3>visivel</h3><p>um</p></article>
      <article class="carrossel-item"><h3>parcial</h3><p>dois</p></article>
      <article class="carrossel-item"><h3>fora</h3><p>tres</p></article>
    </div></div>
    <div class="data-grade">
      <figure class="grafico">grafico repos</figure>
      <div class="tabela-wrap"><table><tbody><tr><td>repo</td><td>linguagem</td></tr></tbody></table></div>
    </div>
    <p class="nowrap">text sem quebra</p>
    <div class="invisivel"><span>escondido</span><span class="reaparece">reaparece</span></div>
    <div class="layer">layer</div>
    <div class="alto"></div>
  </main>
  <footer><div class="rodape-inner">
    <span>logo</span>
    <bruno-status class="rodape-status">text de reserva do rodape</bruno-status>
    <com-slot>text do slot</com-slot>
    <span>© 2026</span>
  </div></footer>
  <script>
    // Menu nasce aberto (estado persistido vazando): a tela base
    // tem que fechar; o estado declared abre de novo.
    const botao = document.getElementById("labs-botao");
    const menu = document.getElementById("labs-menu");
    function fechar() { menu.hidden = true; botao.setAttribute("aria-expanded", "false"); }
    function abrir() { menu.hidden = false; botao.setAttribute("aria-expanded", "true"); }
    botao.addEventListener("click", abrir);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
    document.getElementById("trilho").scrollLeft = 356;
    customElements.define("bruno-status", class extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "open" }).innerHTML =
          '<span class="status" style="white-space:nowrap">Aberto a desafios</span>';
      }
    });
    customElements.define("com-slot", class extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "open" }).innerHTML = "<div><slot></slot></div>";
      }
    });
  </script>
</body></html>`;

function* walk(no, ancestorHidden = false) {
  yield { no, ancestorHidden };
  for (const filho of no.children ?? [])
    yield* walk(filho, ancestorHidden || Boolean(no.hidden));
}
const all = (root) => [...walk(root)].map(({ no }) => no);
const byClass = (root, classe) =>
  all(root).filter((no) => (no.classes ?? []).includes(classe));
const byId = (root, id) => all(root).find((no) => no.id === id);
const texts = (root) =>
  all(root)
    .map((no) => no.text)
    .filter(Boolean);

async function captureFixture() {
  const root = mkdtempSync(join(tmpdir(), "briefing-capture-geometry-"));
  writeFileSync(join(root, "index.html"), HTML);
  const server = await serveStaticDir(root);
  const capture = resolveCapture(root, {
    capture: {
      themes: [],
      locales: [],
      states: [
        {
          name: "menu-labs",
          breakpoints: ["wide"],
          actions: [
            { type: "click", selector: "#labs-botao" },
            { type: "scroll", value: "1200" },
            { type: "wait", ms: 100 },
          ],
        },
      ],
    },
  });
  const site = {
    name: "probe",
    projectRoot: root,
    root,
    builder: "html",
    routes: ["/"],
    breakpoints: [
      { name: "mobile", width: 420, height: 840 },
      { name: "wide", width: 1366, height: 768 },
    ],
    themes: [],
    locales: [],
    outputDir: join(root, "briefingjs"),
    capture,
  };
  try {
    return await captureProduction(site, server.url);
  } finally {
    await server.close();
  }
}

describe("captureMode real: overflow/hidden/state/shadow", () => {
  test("overflow auto, white-space, visibility e defaults semanticos ficam no bundle", async () => {
    const resultado = await captureFixture();
    const screens = resultado.bundle.screens;
    const mobile = screens.find((t) => t.variant === "mobile");
    const wide = screens.find((t) => t.variant === "wide");
    const menuLabs = screens.find((t) => t.variant === "wide·menu-labs");
    expect(mobile && wide && menuLabs).toBeTruthy();

    for (const screen of [mobile, wide]) {
      const trilho = byClass(screen.root, "carrossel-trilho")[0];
      expect(trilho.styles["overflow-x"]).toBe("auto");
      expect(trilho.styles.overflow).toContain("auto");
      const tabelaWrap = byClass(screen.root, "tabela-wrap")[0];
      expect(tabelaWrap.styles["overflow-x"]).toBe("auto");
      // Fundo so no <html> vira fundo efetivo da raiz (nao preto).
      expect(screen.root.styles["background-color"]).toBe("rgb(240, 244, 248)");
      // Defaults semanticos nao sao descartados.
      expect(byClass(screen.root, "nowrap")[0].styles["white-space"]).toBe(
        "nowrap",
      );
      expect(screen.root.styles["white-space"]).toBe("normal");
      expect(screen.root.styles.visibility).toBe("visible");
      expect(screen.root.styles["overflow-x"]).toBe("visible");
      const layer = byClass(screen.root, "layer")[0];
      expect(layer.styles["z-index"]).toBe("1");
      expect(layer.styles.opacity).toBe("1");
      // Item de grade: min-width:auto e o que impede encolher
      // abaixo do conteudo (stats colapsado sem isso no bundle).
      expect(byClass(screen.root, "grafico")[0].styles["min-width"]).toBe(
        "auto",
      );
      // Stats: grade implicita/alinhamento capturados nos dois tamanhos.
      const grade = byClass(screen.root, "data-grade")[0];
      expect(grade.styles["grid-auto-flow"]).toBe("row");
      expect(grade.styles["justify-items"]).toBe("stretch");
      expect(grade.styles["align-content"]).toBe("start");
      expect(grade.styles["grid-template-columns"]).toBeTruthy();
      // Footer: colunas da grade capturadas.
      const rodape = byClass(screen.root, "rodape-inner")[0];
      expect(rodape.styles["grid-template-columns"]).toBeTruthy();
    }
    // Mobile empilha, wide lado a lado (geometria real por breakpoint).
    const gradeMobile = byClass(mobile.root, "data-grade")[0];
    const gradeWide = byClass(wide.root, "data-grade")[0];
    expect(
      gradeMobile.styles["grid-template-columns"].trim().split(/\s+/).length,
    ).toBe(1);
    expect(
      gradeWide.styles["grid-template-columns"].trim().split(/\s+/).length,
    ).toBe(2);

    // Carrossel: clone oculto com filhos ocultos; item visivel sem
    // marca; parcial/fora marcados como recortados, nao ocultos.
    const itens = byClass(wide.root, "carrossel-item");
    expect(itens.length).toBe(4);
    expect(itens[0].hidden).toBe(true);
    for (const filho of itens[0].children) expect(filho.hidden).toBe(true);
    expect(itens[1].hidden).toBeFalsy();
    expect(itens[1].attributes?.["data-briefing-clipped"]).toBeUndefined();
    expect(itens[2].hidden).toBeFalsy();
    expect(itens[2].attributes?.["data-briefing-clipped"]).toBe("partial");
    expect(itens[3].hidden).toBeFalsy();
    expect(itens[3].attributes?.["data-briefing-clipped"]).toBe("true");

    // visibility:hidden esconde, filho visibility:visible reaparece.
    const invisivel = byClass(wide.root, "invisivel")[0];
    expect(invisivel.hidden).toBe(true);
    expect(invisivel.styles.visibility).toBe("hidden");
    const reaparece = byClass(wide.root, "reaparece")[0];
    expect(reaparece.hidden).toBeFalsy();
    expect(reaparece.styles.visibility).toBe("visible");

    // Nenhum filho de oculto (display/clone) fica visivel no bundle.
    for (const screen of screens)
      for (const { no, ancestorHidden } of walk(screen.root))
        if (ancestorHidden && no.styles?.visibility !== "visible")
          expect(no.hidden).toBe(true);

    // Tela base: menu que nasceu aberto fecha (isolamento de
    // estado); estado declared abre e mantem geometria real.
    for (const screen of [mobile, wide]) {
      const menu = byId(screen.root, "labs-menu");
      expect(menu.hidden).toBe(true);
      expect(menu.styles.display).toBe("none");
      expect(menu.rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
      for (const item of byClass(screen.root, "labs-item")) {
        expect(item.hidden).toBe(true);
        expect(item.rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
      }
    }
    const menuAberto = byId(menuLabs.root, "labs-menu");
    expect(menuAberto.hidden).toBeFalsy();
    expect(menuAberto.rect.width).toBe(180);
    expect(menuAberto.rect.height).toBeGreaterThan(0);
    // Mesmo com scroll do estado, oculto nao ganha y=scrollY.
    const invisivelEstado = byClass(menuLabs.root, "invisivel")[0];
    expect(invisivelEstado.rect.y).toBeGreaterThan(0);

    // Shadow sem slot: texto de reserva nao duplica sobre o shadow.
    const status = byClass(wide.root, "rodape-status")[0];
    expect(status.text).toBeUndefined();
    expect(texts(wide.root)).toContain("Aberto a desafios");
    expect(texts(wide.root)).not.toContain("text de reserva do rodape");
    // Shadow com slot: texto do light DOM aparece uma vez.
    expect(texts(wide.root).filter((t) => t === "text do slot").length).toBe(1);
  }, 90_000);
});
