// Captura real (navegador): geometria/estilo que vazava no Figma —
// overflow auto descartado como default, oculto sem propagar pros
// filhos, menu aberto vazando pra tela base, texto de reserva de
// shadow DOM duplicado e fundo só no <html>.
//   bun test tests/capture-geometry.test.mjs
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  captureProduction,
  serveStaticDir,
} from "../src/builders/nitro.ts";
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
  .dados-grade { display: grid; grid-auto-flow: row; justify-items: stretch;
    align-content: start; gap: 20px; }
  @media (min-width: 900px) { .dados-grade { grid-template-columns: 300px 1fr; } }
  .tabela-wrap { overflow-x: auto; }
  .tabela-wrap table { width: 700px; }
  .rodape-inner { display: grid; grid-template-columns: auto 1fr auto; gap: 16px; }
  .nowrap { white-space: nowrap; }
  .invisivel { visibility: hidden; }
  .invisivel .reaparece { visibility: visible; }
  .camada { z-index: 1; opacity: 1; position: relative; }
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
    <div class="dados-grade">
      <figure class="grafico">grafico repos</figure>
      <div class="tabela-wrap"><table><tbody><tr><td>repo</td><td>linguagem</td></tr></tbody></table></div>
    </div>
    <p class="nowrap">texto sem quebra</p>
    <div class="invisivel"><span>escondido</span><span class="reaparece">reaparece</span></div>
    <div class="camada">camada</div>
    <div class="alto"></div>
  </main>
  <footer><div class="rodape-inner">
    <span>logo</span>
    <bruno-status class="rodape-status">texto de reserva do rodape</bruno-status>
    <com-slot>texto do slot</com-slot>
    <span>© 2026</span>
  </div></footer>
  <script>
    // Menu nasce aberto (estado persistido vazando): a tela base
    // tem que fechar; o estado declarado abre de novo.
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
  for (const filho of no.filhos ?? [])
    yield* walk(filho, ancestorHidden || Boolean(no.oculto));
}
const all = (raiz) => [...walk(raiz)].map(({ no }) => no);
const byClass = (raiz, classe) =>
  all(raiz).filter((no) => (no.classes ?? []).includes(classe));
const byId = (raiz, id) => all(raiz).find((no) => no.id === id);
const texts = (raiz) => all(raiz).map((no) => no.texto).filter(Boolean);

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
    outputDir: join(root, "briefing"),
    capture,
  };
  try {
    return await captureProduction(site, server.url);
  } finally {
    await server.close();
  }
}

describe("captura real: overflow/oculto/estado/shadow", () => {
  test("overflow auto, white-space, visibility e defaults semanticos ficam no bundle", async () => {
    const resultado = await captureFixture();
    const telas = resultado.bundle.telas;
    const mobile = telas.find((t) => t.variante === "mobile");
    const wide = telas.find((t) => t.variante === "wide");
    const menuLabs = telas.find((t) => t.variante === "wide·menu-labs");
    expect(mobile && wide && menuLabs).toBeTruthy();

    for (const tela of [mobile, wide]) {
      const trilho = byClass(tela.raiz, "carrossel-trilho")[0];
      expect(trilho.estilos["overflow-x"]).toBe("auto");
      expect(trilho.estilos.overflow).toContain("auto");
      const tabelaWrap = byClass(tela.raiz, "tabela-wrap")[0];
      expect(tabelaWrap.estilos["overflow-x"]).toBe("auto");
      // Fundo so no <html> vira fundo efetivo da raiz (nao preto).
      expect(tela.raiz.estilos["background-color"]).toBe("rgb(240, 244, 248)");
      // Defaults semanticos nao sao descartados.
      expect(byClass(tela.raiz, "nowrap")[0].estilos["white-space"]).toBe("nowrap");
      expect(tela.raiz.estilos["white-space"]).toBe("normal");
      expect(tela.raiz.estilos.visibility).toBe("visible");
      expect(tela.raiz.estilos["overflow-x"]).toBe("visible");
      const camada = byClass(tela.raiz, "camada")[0];
      expect(camada.estilos["z-index"]).toBe("1");
      expect(camada.estilos.opacity).toBe("1");
      // Item de grade: min-width:auto e o que impede encolher
      // abaixo do conteudo (stats colapsado sem isso no bundle).
      expect(byClass(tela.raiz, "grafico")[0].estilos["min-width"]).toBe("auto");
      // Stats: grade implicita/alinhamento capturados nos dois tamanhos.
      const grade = byClass(tela.raiz, "dados-grade")[0];
      expect(grade.estilos["grid-auto-flow"]).toBe("row");
      expect(grade.estilos["justify-items"]).toBe("stretch");
      expect(grade.estilos["align-content"]).toBe("start");
      expect(grade.estilos["grid-template-columns"]).toBeTruthy();
      // Footer: colunas da grade capturadas.
      const rodape = byClass(tela.raiz, "rodape-inner")[0];
      expect(rodape.estilos["grid-template-columns"]).toBeTruthy();
    }
    // Mobile empilha, wide lado a lado (geometria real por breakpoint).
    const gradeMobile = byClass(mobile.raiz, "dados-grade")[0];
    const gradeWide = byClass(wide.raiz, "dados-grade")[0];
    expect(gradeMobile.estilos["grid-template-columns"].trim().split(/\s+/).length).toBe(1);
    expect(gradeWide.estilos["grid-template-columns"].trim().split(/\s+/).length).toBe(2);

    // Carrossel: clone oculto com filhos ocultos; item visivel sem
    // marca; parcial/fora marcados como recortados, nao ocultos.
    const itens = byClass(wide.raiz, "carrossel-item");
    expect(itens.length).toBe(4);
    expect(itens[0].oculto).toBe(true);
    for (const filho of itens[0].filhos) expect(filho.oculto).toBe(true);
    expect(itens[1].oculto).toBeFalsy();
    expect(itens[1].atributos?.["data-briefing-clipped"]).toBeUndefined();
    expect(itens[2].oculto).toBeFalsy();
    expect(itens[2].atributos?.["data-briefing-clipped"]).toBe("partial");
    expect(itens[3].oculto).toBeFalsy();
    expect(itens[3].atributos?.["data-briefing-clipped"]).toBe("true");

    // visibility:hidden esconde, filho visibility:visible reaparece.
    const invisivel = byClass(wide.raiz, "invisivel")[0];
    expect(invisivel.oculto).toBe(true);
    expect(invisivel.estilos.visibility).toBe("hidden");
    const reaparece = byClass(wide.raiz, "reaparece")[0];
    expect(reaparece.oculto).toBeFalsy();
    expect(reaparece.estilos.visibility).toBe("visible");

    // Nenhum filho de oculto (display/clone) fica visivel no bundle.
    for (const tela of telas)
      for (const { no, ancestorHidden } of walk(tela.raiz))
        if (ancestorHidden && no.estilos?.visibility !== "visible")
          expect(no.oculto).toBe(true);

    // Tela base: menu que nasceu aberto fecha (isolamento de
    // estado); estado declarado abre e mantem geometria real.
    for (const tela of [mobile, wide]) {
      const menu = byId(tela.raiz, "labs-menu");
      expect(menu.oculto).toBe(true);
      expect(menu.estilos.display).toBe("none");
      expect(menu.retangulo).toEqual({ x: 0, y: 0, largura: 0, altura: 0 });
      for (const item of byClass(tela.raiz, "labs-item")) {
        expect(item.oculto).toBe(true);
        expect(item.retangulo).toEqual({ x: 0, y: 0, largura: 0, altura: 0 });
      }
    }
    const menuAberto = byId(menuLabs.raiz, "labs-menu");
    expect(menuAberto.oculto).toBeFalsy();
    expect(menuAberto.retangulo.largura).toBe(180);
    expect(menuAberto.retangulo.altura).toBeGreaterThan(0);
    // Mesmo com scroll do estado, oculto nao ganha y=scrollY.
    const invisivelEstado = byClass(menuLabs.raiz, "invisivel")[0];
    expect(invisivelEstado.retangulo.y).toBeGreaterThan(0);

    // Shadow sem slot: texto de reserva nao duplica sobre o shadow.
    const status = byClass(wide.raiz, "rodape-status")[0];
    expect(status.texto).toBeUndefined();
    expect(texts(wide.raiz)).toContain("Aberto a desafios");
    expect(texts(wide.raiz)).not.toContain("texto de reserva do rodape");
    // Shadow com slot: texto do light DOM aparece uma vez.
    expect(texts(wide.raiz).filter((t) => t === "texto do slot").length).toBe(1);
  }, 90_000);
});
