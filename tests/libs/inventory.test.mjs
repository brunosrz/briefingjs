// Full planned inventory: every lib from lab package.json +
// docs/STACKS-DE-TESTE.md + docs/COMPATIBILIDADE.md has a
// handler with detect/extract/emit, including non-visual libs
// (state/validation/data/i18n/dates).
import { describe, expect, test } from "bun:test";
import { handlerFor, LIB_HANDLERS } from "../../src/libs/index.ts";

const node = (extra = {}) => ({
  tag: "div",
  classes: [],
  styles: {},
  children: [],
  text: "conteúdo",
  ...extra,
});

describe("lib inventory registry", () => {
  test("priorities sorted, kinds unique, full inventory count", () => {
    const priorities = LIB_HANDLERS.map((h) => h.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
    expect(new Set(LIB_HANDLERS.map((h) => h.kind)).size).toBe(
      LIB_HANDLERS.length,
    );
    // 18 pre-existing + 85 planned-inventory handlers
    expect(LIB_HANDLERS.length).toBe(103);
  });

  test("every handler detect/extract/emit round-trips", () => {
    for (const handler of LIB_HANDLERS) {
      const fixture = node({
        attributes: {
          "data-briefing-reconhecido":
            { recharts: "grafico", graph: "grafo", carousel: "carrossel" }[
              handler.kind
            ] ?? handler.kind,
          "data-briefing-lib-series": '[{"label":"a","value":3}]',
          "data-briefing-lib-fields": "email,senha",
          "data-briefing-lib-errors": "email inválido",
          "data-briefing-lib-keys": "contador,tema",
          "data-briefing-lib-store": "lab",
          "data-briefing-lib-locale": "pt-BR",
          "data-briefing-lib-detail": "detalhe",
          "data-briefing-lib-tokens": "color-primary",
          "data-briefing-lib-columns": "nome,preço",
          "data-briefing-lib-row-count": "12",
          "data-briefing-lib-status": "success",
          "data-briefing-lib-center": "-23.5,-46.6",
          "data-briefing-lib-zoom": "12",
          "data-briefing-lib-markers": "casa",
          "data-briefing-lib-objects": "cubo",
          "data-briefing-lib-items": "card-1,card-2",
          "data-briefing-lib-active-id": "card-1",
          "data-briefing-lib-progress": "0.5",
          "data-briefing-lib-duration": "1.2",
          "data-briefing-lib-language": "typescript",
          "data-icon": "lucide:home",
          "aria-label": handler.kind,
        },
        classes: [`lib-fixture-${handler.kind}`, "lucide", "lucide-home"],
      });
      // Monaco/xterm/etc. detect by their own markers too; the
      // declared role attribute is the shared contract.
      expect(handler.detect(fixture), handler.kind).toBe(true);
      const state = handler.extract(fixture);
      expect(state.kind, handler.kind).toBe(handler.kind);
      const emitted = handler.emit(fixture, state);
      expect(emitted.attributes["data-briefing-lib"], handler.kind).toBe(
        handler.kind,
      );
    }
  });

  test("non-visual libs keep typed state", () => {
    const byKind = (kind) => LIB_HANDLERS.find((h) => h.kind === kind);
    const zod = byKind("zod").extract(
      node({
        attributes: {
          "data-briefing-lib-fields": "email,senha",
          "data-briefing-lib-errors": "email inválido",
        },
      }),
    );
    expect(zod.fields).toEqual(["email", "senha"]);
    expect(zod.errors).toEqual(["email inválido"]);

    const zustand = byKind("zustand").extract(
      node({
        attributes: {
          "data-briefing-lib-store": "lab",
          "data-briefing-lib-keys": "contador,tema",
        },
      }),
    );
    expect(zustand.store).toBe("lab");
    expect(zustand.keys).toContain("contador");

    const paraglide = byKind("paraglide").extract(
      node({ attributes: { lang: "pt-BR" } }),
    );
    expect(paraglide.locale).toBe("pt-BR");
  });

  test("category emit preserves structured children, synthetic only collapsed", () => {
    // Regressão sistêmica (markdown/radix no CI do #13): handler de
    // categoria achatando DOM estruturado em p sintético perde
    // hierarquia/geometria e reprova o comparador do .fig.
    const structured = node({
      classes: ["ant-menu"],
      children: [
        node({ tag: "ul", children: [node({ tag: "li", text: "Item" })] }),
        node({ tag: "blockquote", text: "Citação" }),
      ],
    });
    const emitted = handlerFor(structured).emit(
      structured,
      handlerFor(structured).extract(structured),
    );
    expect(emitted.children.map((child) => child.tag)).toEqual([
      "ul",
      "blockquote",
    ]);
    const collapsed = node({ classes: ["ant-menu"], text: "Menu" });
    const collapsedEmitted = handlerFor(collapsed).emit(
      collapsed,
      handlerFor(collapsed).extract(collapsed),
    );
    expect(JSON.stringify(collapsedEmitted)).toContain("Menu");
  });

  test("specific handlers win over generic tailwind", () => {
    const mui = node({
      classes: ["MuiButton-root", "bg-blue-500", "p-4", "flex"],
    });
    expect(handlerFor(mui)?.kind).toBe("mui");
    const plain = node({ classes: ["bg-blue-500", "p-4", "flex", "gap-2"] });
    expect(handlerFor(plain)?.kind).toBe("tailwind");
  });
});
