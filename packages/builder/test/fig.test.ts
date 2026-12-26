import assert from "node:assert/strict";
import { test } from "node:test";
import { escreverFig, lerFig } from "../src/fig.js";
import {
  codificarMensagem,
  codificarSchema,
  decodificarMensagem,
  decodificarSchema,
  type SchemaKiwi,
} from "../src/kiwi.js";

// noUncheckedIndexedAccess: índice pode faltar; no teste, falta = falha.
function definido<T>(valor: T | undefined, oQue: string): T {
  assert.ok(valor !== undefined, `esperava ${oQue}`);
  return valor;
}

// Schema sintético no espírito do NodeChange real: enum, struct,
// message com array e campos opcionais esparsos.
const schema: SchemaKiwi = {
  definicoes: [
    {
      nome: "NodeType",
      tipo: "enum",
      campos: [
        { nome: "FRAME", tipo: "uint", valor: 0 },
        { nome: "TEXT", tipo: "uint", valor: 1 },
        { nome: "RECTANGLE", tipo: "uint", valor: 2 },
      ],
    },
    {
      nome: "Vector",
      tipo: "struct",
      campos: [
        { nome: "x", tipo: "float", valor: 0 },
        { nome: "y", tipo: "float", valor: 0 },
      ],
    },
    {
      nome: "NodeChange",
      tipo: "message",
      campos: [
        { nome: "guid", tipo: "string", valor: 1 },
        { nome: "type", tipo: "NodeType", valor: 2 },
        { nome: "name", tipo: "string", valor: 5 },
        { nome: "size", tipo: "Vector", valor: 10 },
        { nome: "visible", tipo: "bool", valor: 12 },
        { nome: "children", tipo: "NodeChange", array: true, valor: 20 },
      ],
    },
    {
      nome: "Message",
      tipo: "message",
      campos: [
        { nome: "nodeChanges", tipo: "NodeChange", array: true, valor: 1 },
      ],
    },
  ],
};

test("kiwi: schema binário round-trip", () => {
  const bytes = codificarSchema(schema);
  const lido = decodificarSchema(bytes);
  assert.equal(lido.definicoes.length, 4);
  const def2 = definido(lido.definicoes[2], "definição 2");
  assert.equal(definido(def2.campos[2], "campo name").nome, "name");
  assert.equal(definido(def2.campos[2], "campo name").valor, 5);
  assert.equal(definido(def2.campos[5], "campo array").array, true);
  assert.deepEqual(codificarSchema(lido), bytes);
});

test("kiwi: exemplo conhecido do formato (message ABC { int[] xyz = 1 })", () => {
  const bytes = new Uint8Array([
    1, 65, 66, 67, 0, 2, 1, 120, 121, 122, 0, 5, 1, 1,
  ]);
  const lido = decodificarSchema(bytes);
  const abc = definido(lido.definicoes[0], "definição ABC");
  assert.equal(abc.nome, "ABC");
  assert.equal(abc.tipo, "message");
  const xyz = definido(abc.campos[0], "campo xyz");
  assert.equal(xyz.tipo, "int");
  assert.equal(xyz.array, true);
  assert.deepEqual(codificarSchema(lido), bytes);
});

test("kiwi: mensagem round-trip com enum, struct, array e float", () => {
  const valor = {
    nodeChanges: [
      {
        guid: "1:2",
        type: "FRAME",
        name: "Tela",
        size: { x: 390.5, y: 844 },
        visible: true,
        children: [{ guid: "1:3", type: "TEXT", name: "Oi" }],
      },
    ],
  };
  const bytes = codificarMensagem(schema, "Message", valor);
  assert.deepEqual(decodificarMensagem(schema, "Message", bytes), valor);
});

test(".fig: escrever, reler, adicionar frame e regravar", () => {
  const inicial = {
    nodeChanges: [{ guid: "0:1", type: "FRAME", name: "Página" }],
  };
  const arquivo = escreverFig(schema, "Message", inicial);
  const lido = lerFig(arquivo, "Message");
  assert.equal(lido.versao, 101);
  assert.deepEqual(lido.mensagem, inicial);
  assert.ok(lido.entradas.has("canvas.fig"));
  assert.ok(lido.entradas.has("thumbnail.png"));

  // Round-trip de edição: adiciona um frame e reparseia.
  const msg = lido.mensagem as typeof inicial;
  msg.nodeChanges.push({
    guid: "0:2",
    type: "FRAME",
    name: "Novo frame",
  } as never);
  const regravado = escreverFig(lido.schema, "Message", msg, lido.versao);
  const relido = lerFig(regravado, "Message") as unknown as {
    mensagem: typeof inicial;
  };
  assert.equal(relido.mensagem.nodeChanges.length, 2);
  assert.equal(
    definido(relido.mensagem.nodeChanges[1], "frame novo").name,
    "Novo frame",
  );
});

test("kiwi: float nos bytes do formato real (rotacionado 23, LE, zero=1 byte)", () => {
  const schemaFloat: SchemaKiwi = {
    definicoes: [
      {
        nome: "M",
        tipo: "message",
        campos: [
          { nome: "a", tipo: "float", valor: 1 },
          { nome: "b", tipo: "float", valor: 2 },
          { nome: "c", tipo: "float", valor: 3 },
          { nome: "bytes", tipo: "byte", array: true, valor: 4 },
          { nome: "grande", tipo: "uint64", valor: 5 },
        ],
      },
    ],
  };
  const valor = {
    a: 0,
    b: 1,
    c: 390.5,
    bytes: new Uint8Array([1, 2, 255]),
    grande: 1798235107,
  };
  const bytes = codificarMensagem(schemaFloat, "M", valor);
  // campo 1 (a=0): id 1 + um byte zero; campo 2 (b=1): id 2 + 7f 00 00 00
  assert.deepEqual([...bytes.slice(0, 7)], [1, 0, 2, 127, 0, 0, 0]);
  assert.deepEqual(decodificarMensagem(schemaFloat, "M", bytes), valor);
});
