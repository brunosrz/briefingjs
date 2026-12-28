import { describe, expect, test } from "bun:test";
import { loadContract } from "./helpers/contract.mjs";

const { detectComponents } = await loadContract("../src/core/components.ts");

function node(tag, extra = {}) {
  return { tag, classes: [], styles: {}, children: [], ...extra };
}

function screen(themeName) {
  return {
    route: "/",
    title: "lab",
    size: { name: "wide", width: 1366, height: 800 },
    themeName,
    language: "pt-BR",
    root: node("body", {
      children: [
        node("header", {
          classes: ["topo"],
          children: [
            node("nav", {
              children: [
                node("a", { text: "Sobre" }),
                node("a", { text: "Labs" }),
              ],
            }),
          ],
        }),
        node("main", {
          id: "inicio",
          children: [
            node("section", {
              id: "playground",
              children: [
                node("h2", { text: "Playground" }),
                node("div", {
                  classes: ["abas"],
                  children: [
                    node("button", { text: "editor" }),
                    node("button", { text: "terminal" }),
                  ],
                }),
              ],
            }),
            node("section", {
              id: "projetos",
              children: [
                node("h2", { text: "Projetos" }),
                node("article", {
                  classes: ["projeto-card"],
                  children: [
                    node("h3", { text: "Vectora" }),
                    node("p", { text: "x" }),
                  ],
                }),
              ],
            }),
          ],
        }),
        node("footer", {
          children: [
            node("div", {
              children: [
                node("span", { text: "brunosrz" }),
                node("span", { text: "2026" }),
              ],
            }),
          ],
        }),
      ],
    }),
  };
}

describe("detecção de componentes no bundle real", () => {
  test("main é região da página, não componente: seções viram componentes nomeados", () => {
    const components = detectComponents([screen("light"), screen("dark")]);
    const names = components.map((component) => component.name);
    // Bundle real 2026-12-28: Inicio/Inicio2/Inicio3 engoliam a página
    // inteira e Playground/Projetos nunca viravam componente.
    expect(names).not.toContain("Inicio");
    expect(names.some((name) => /^Inicio\d+$/.test(name))).toBe(false);
    expect(names).toContain("Playground");
    expect(names).toContain("Projetos");
    expect(names).toContain("Header");
  });

  test("mesma identidade em estado/tema distinto é um componente só, não Playground2/Topo2", () => {
    const state = screen("dark");
    // Estado de aba muda a estrutura capturada do Playground e o
    // tema muda a do header: assinatura difere, identidade não.
    state.root.children[1].children[0].children.push(
      node("div", {
        classes: ["saida"],
        children: [node("span", { text: "ok" })],
      }),
    );
    state.root.children[0].children.push(
      node("button", { classes: ["tema"], text: "tema" }),
    );
    const components = detectComponents([
      screen("light"),
      screen("light"),
      state,
      structuredClone(state),
    ]);
    const names = components.map((component) => component.name);
    expect(names.filter((name) => name.startsWith("Playground"))).toEqual([
      "Playground",
    ]);
    expect(names.filter((name) => name.startsWith("Header"))).toEqual([
      "Header",
    ]);
    const playground = components.find(
      (component) => component.name === "Playground",
    );
    expect(playground.occurrences).toBe(4);
  });

  test("landmark sem marcador nomeia pelo papel, sem ComBloco nem índice", () => {
    const components = detectComponents([screen("light"), screen("dark")]);
    const names = components.map((component) => component.name);
    // Bundle real: RodapeComBloco6 — forma dos filhos + índice do grupo
    // não é identidade; footer repetido é o rodapé da página.
    expect(names).toContain("Footer");
    expect(names.some((name) => /ComBloco\d*$/.test(name))).toBe(false);
  });
});
