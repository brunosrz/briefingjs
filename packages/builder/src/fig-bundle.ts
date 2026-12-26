// Bundle -> .fig direto: monta a mensagem NodeChange (schema nosso,
// no espírito do formato real) com página, frames por tela,
// componentes, instâncias e variáveis claro/escuro, e grava pelo
// contêiner de fig.ts. Honestidade: o schema é sintético — abrir no
// Figma real ainda não foi exercitado (depende de .fig real pra
// conferir o schema de verdade). O round-trip lerFig prova que o
// arquivo é íntegro e carrega tudo que o bundle tinha.

import { escreverFig } from "./fig.js";
import type { SchemaKiwi, ValorKiwi } from "./kiwi.js";
import type { Bundle, No } from "./types.js";

export const SCHEMA_FIG: SchemaKiwi = {
  definicoes: [
    {
      nome: "NodeType",
      tipo: "enum",
      campos: [
        { nome: "DOCUMENT", tipo: "uint", valor: 0 },
        { nome: "PAGE", tipo: "uint", valor: 1 },
        { nome: "FRAME", tipo: "uint", valor: 2 },
        { nome: "COMPONENT", tipo: "uint", valor: 3 },
        { nome: "INSTANCE", tipo: "uint", valor: 4 },
        { nome: "TEXT", tipo: "uint", valor: 5 },
        { nome: "RECTANGLE", tipo: "uint", valor: 6 },
      ],
    },
    {
      nome: "LayoutMode",
      tipo: "enum",
      campos: [
        { nome: "NONE", tipo: "uint", valor: 0 },
        { nome: "HORIZONTAL", tipo: "uint", valor: 1 },
        { nome: "VERTICAL", tipo: "uint", valor: 2 },
        { nome: "GRID", tipo: "uint", valor: 3 },
      ],
    },
    {
      nome: "Vector",
      tipo: "struct",
      campos: [
        { nome: "x", tipo: "float", valor: 0 },
        { nome: "y", tipo: "float", valor: 1 },
      ],
    },
    {
      nome: "Color",
      tipo: "struct",
      campos: [
        { nome: "r", tipo: "float", valor: 0 },
        { nome: "g", tipo: "float", valor: 1 },
        { nome: "b", tipo: "float", valor: 2 },
        { nome: "a", tipo: "float", valor: 3 },
      ],
    },
    {
      nome: "NodeChange",
      tipo: "message",
      campos: [
        { nome: "guid", tipo: "string", valor: 1 },
        { nome: "type", tipo: "NodeType", valor: 2 },
        { nome: "name", tipo: "string", valor: 3 },
        { nome: "visible", tipo: "bool", valor: 4 },
        { nome: "size", tipo: "Vector", valor: 5 },
        { nome: "fill", tipo: "Color", valor: 6 },
        { nome: "characters", tipo: "string", valor: 7 },
        { nome: "fontSize", tipo: "float", valor: 8 },
        { nome: "fontFamily", tipo: "string", valor: 9 },
        { nome: "layoutMode", tipo: "LayoutMode", valor: 10 },
        { nome: "itemSpacing", tipo: "float", valor: 11 },
        { nome: "paddingTop", tipo: "float", valor: 12 },
        { nome: "paddingRight", tipo: "float", valor: 13 },
        { nome: "paddingBottom", tipo: "float", valor: 14 },
        { nome: "paddingLeft", tipo: "float", valor: 15 },
        { nome: "cornerRadius", tipo: "float", valor: 16 },
        { nome: "componentId", tipo: "string", valor: 17 },
        { nome: "children", tipo: "NodeChange", array: true, valor: 18 },
      ],
    },
    {
      nome: "Variable",
      tipo: "message",
      campos: [
        { nome: "name", tipo: "string", valor: 1 },
        { nome: "claro", tipo: "string", valor: 2 },
        { nome: "escuro", tipo: "string", valor: 3 },
      ],
    },
    {
      nome: "Message",
      tipo: "message",
      campos: [
        { nome: "nodeChanges", tipo: "NodeChange", array: true, valor: 1 },
        { nome: "variables", tipo: "Variable", array: true, valor: 2 },
      ],
    },
  ],
};

function cor(valor: string | undefined): ValorKiwi | null {
  if (!valor) return null;
  const hex = valor.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1] ?? "0", 16);
    return {
      r: ((n >> 16) & 255) / 255,
      g: ((n >> 8) & 255) / 255,
      b: (n & 255) / 255,
      a: 1,
    };
  }
  const rgba = valor.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\)/,
  );
  if (rgba) {
    return {
      r: Number(rgba[1]) / 255,
      g: Number(rgba[2]) / 255,
      b: Number(rgba[3]) / 255,
      a: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  return null;
}

function px(valor: string | undefined): number | null {
  if (!valor) return null;
  const m = valor.match(/^(-?[\d.]+)px$/);
  return m ? Number(m[1]) : null;
}

function padding(no: No, lado: string, indice: number): number | null {
  const direto = px(no.estilos[`padding-${lado}`]);
  if (direto !== null) return direto;
  const partes = (no.estilos.padding ?? "").split(/\s+/).map(px);
  if (partes.some((p) => p === null)) return null;
  if (partes.length === 1) return partes[0] ?? null;
  if (partes.length === 2) return partes[indice % 2] ?? null;
  if (partes.length === 4) return partes[indice] ?? null;
  return null;
}

let contadorGuid = 0;
function guid(): string {
  return `0:${++contadorGuid}`;
}

function nomeDoNo(no: No): string {
  const id = no.id ? `#${no.id}` : "";
  const classes = no.classes.length ? `.${no.classes.join(".")}` : "";
  return `${no.tag}${id}${classes}`;
}

function converterNo(
  no: No,
  nomes: Map<string, string>,
  expandir: boolean,
): ValorKiwi {
  const saida: Record<string, ValorKiwi> = {
    guid: guid(),
    name: nomeDoNo(no),
    visible: !no.oculto,
  };
  if (no.componente && !expandir) {
    saida.type = "INSTANCE";
    saida.componentId = no.componente;
    saida.name = nomes.get(no.componente) ?? no.componente;
    if (no.texto) saida.characters = no.texto;
    return saida;
  }
  const ehTexto =
    no.filhos.length === 0 &&
    !!no.texto &&
    [
      "p",
      "span",
      "a",
      "h1",
      "h2",
      "h3",
      "h4",
      "li",
      "td",
      "th",
      "label",
      "button",
      "summary",
      "strong",
      "output",
      "figcaption",
    ].includes(no.tag);
  saida.type = ehTexto ? "TEXT" : "FRAME";
  if (no.retangulo) {
    saida.size = { x: no.retangulo.largura, y: no.retangulo.altura };
  } else {
    const largura = px(no.estilos.width);
    const altura = px(no.estilos.height);
    if (largura !== null || altura !== null) {
      saida.size = { x: largura ?? 0, y: altura ?? 0 };
    }
  }
  const fill = cor(no.estilos["background-color"]);
  if (fill) saida.fill = fill;
  if (no.texto) saida.characters = no.texto;
  const fonte = px(no.estilos["font-size"]);
  if (fonte !== null) saida.fontSize = fonte;
  if (no.estilos["font-family"]) saida.fontFamily = no.estilos["font-family"];
  const display = no.estilos.display;
  if (display === "flex" || display === "inline-flex") {
    saida.layoutMode =
      no.estilos["flex-direction"] === "column" ? "VERTICAL" : "HORIZONTAL";
  } else if (display === "grid") {
    saida.layoutMode = "GRID";
  }
  const gap = px(no.estilos.gap ?? no.estilos["column-gap"]);
  if (gap !== null) saida.itemSpacing = gap;
  const lados = ["top", "right", "bottom", "left"] as const;
  const campos = [
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
  ] as const;
  lados.forEach((lado, i) => {
    const valor = padding(no, lado, i);
    const campo = campos[i];
    if (valor !== null && campo) saida[campo] = valor;
  });
  const raio = px(no.estilos["border-radius"]);
  if (raio !== null) saida.cornerRadius = raio;
  if (no.filhos.length) {
    saida.children = no.filhos.map((f) => converterNo(f, nomes, false));
  }
  return saida;
}

export function bundleParaMensagem(bundle: Bundle): ValorKiwi {
  contadorGuid = 0;
  const nomes = new Map(bundle.componentes.map((c) => [c.id, c.nome]));
  const filhos: ValorKiwi[] = [];

  for (const componente of bundle.componentes) {
    const modelo = converterNo(componente.modelo, nomes, true) as Record<
      string,
      ValorKiwi
    >;
    modelo.type = "COMPONENT";
    modelo.name = componente.nome;
    modelo.componentId = componente.id;
    filhos.push(modelo);
  }
  for (const tela of bundle.telas) {
    filhos.push({
      guid: guid(),
      type: "FRAME",
      name: `${tela.rota} · ${tela.tamanho.nome}`,
      visible: true,
      size: { x: tela.tamanho.largura, y: tela.tamanho.altura },
      layoutMode: "VERTICAL",
      children: [converterNo(tela.raiz, nomes, false)],
    });
  }

  const nomesVars = [
    ...new Set([
      ...Object.keys(bundle.theme.claro),
      ...Object.keys(bundle.theme.escuro),
    ]),
  ].sort();
  return {
    nodeChanges: [
      {
        guid: guid(),
        type: "DOCUMENT",
        name: bundle.projeto.nome,
        visible: true,
        children: [
          {
            guid: guid(),
            type: "PAGE",
            name: "Página 1",
            visible: true,
            children: filhos,
          },
        ],
      },
    ],
    variables: nomesVars.map((nome) => ({
      name: nome,
      claro: bundle.theme.claro[nome] ?? "",
      escuro: bundle.theme.escuro[nome] ?? "",
    })),
  };
}

export function gerarFig(bundle: Bundle): Uint8Array {
  return escreverFig(SCHEMA_FIG, "Message", bundleParaMensagem(bundle));
}
