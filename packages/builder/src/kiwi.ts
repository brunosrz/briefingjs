// Codec kiwi genérico (formato binário do Evan Wallace, usado pelo
// .fig): schema binário embutido + mensagem codificada contra ele.
// Implementado da descrição pública do formato: varuint LEB128,
// varint zigzag, float com bits rotacionados, string NUL-terminada,
// message = (id, valor)* 0, struct = campos em ordem, enum = varuint.

export type TipoKiwi =
  | "bool"
  | "byte"
  | "int"
  | "uint"
  | "float"
  | "string"
  | "int64"
  | "uint64"
  | string; // nome de outra definição

export interface CampoKiwi {
  nome: string;
  tipo: TipoKiwi;
  array?: boolean;
  valor: number; // id do campo (message) ou valor do membro (enum)
}

export interface DefinicaoKiwi {
  nome: string;
  tipo: "enum" | "struct" | "message";
  campos: CampoKiwi[];
}

export interface SchemaKiwi {
  definicoes: DefinicaoKiwi[];
}

export type ValorKiwi =
  | boolean
  | number
  | string
  | Uint8Array // byte[]
  | ValorKiwi[]
  | { [campo: string]: ValorKiwi };

const TIPOS_BASE: Record<string, number> = {
  bool: -1,
  byte: -2,
  int: -3,
  uint: -4,
  float: -5,
  string: -6,
  int64: -7,
  uint64: -8,
};
const BASE_POR_ID = new Map(
  Object.entries(TIPOS_BASE).map(([nome, id]) => [id, nome]),
);
const KIND = { enum: 0, struct: 1, message: 2 } as const;
const KIND_POR_ID = ["enum", "struct", "message"] as const;

class Escritor {
  bytes: number[] = [];
  byte(b: number) {
    this.bytes.push(b & 0xff);
  }
  varuint(v: number) {
    let n = v >>> 0;
    do {
      let b = n & 0x7f;
      n >>>= 7;
      if (n) b |= 0x80;
      this.byte(b);
    } while (n);
  }
  varint(v: number) {
    this.varuint(((v << 1) ^ (v >> 31)) >>> 0);
  }
  varuint64(v: number) {
    let n = BigInt(Math.trunc(v)) & 0xffffffffffffffffn;
    for (let i = 0; i < 8; i++) {
      const b = Number(n & 0x7fn);
      n >>= 7n;
      if (n === 0n) {
        this.byte(b);
        return;
      }
      this.byte(b | 0x80);
    }
    this.byte(Number(n & 0xffn));
  }
  texto(s: string) {
    // NUL dentro da string a encerraria cedo: fora.
    for (const b of new TextEncoder().encode(s.replaceAll("\0", "")))
      this.byte(b);
    this.byte(0);
  }
  float(v: number) {
    // Kiwi de verdade (conferido no .fig real e no FigCraft):
    // bits rotacionados 23 pra direita (expoente primeiro),
    // little-endian; zero (byte baixo zerado) vira um byte só.
    const buf = new DataView(new ArrayBuffer(4));
    buf.setFloat32(0, v);
    const bits = buf.getUint32(0);
    const rotacionado = ((bits >>> 23) | (bits << 9)) >>> 0;
    if ((rotacionado & 0xff) === 0) {
      this.byte(0);
      return;
    }
    this.byte(rotacionado);
    this.byte(rotacionado >>> 8);
    this.byte(rotacionado >>> 16);
    this.byte(rotacionado >>> 24);
  }
  resultado(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

class Leitor {
  pos = 0;
  constructor(private dados: Uint8Array) {}
  byte(): number {
    if (this.pos >= this.dados.length) throw new Error("kiwi: fim inesperado");
    const valor = this.dados[this.pos++];
    if (valor === undefined) throw new Error("kiwi: fim inesperado");
    return valor;
  }
  varuint(): number {
    let resultado = 0;
    let shift = 0;
    for (;;) {
      const b = this.byte();
      resultado |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return resultado >>> 0;
      shift += 7;
      if (shift > 35) throw new Error("kiwi: varuint longo demais");
    }
  }
  varint(): number {
    const n = this.varuint();
    return (n >>> 1) ^ -(n & 1);
  }
  texto(): string {
    const inicio = this.pos;
    while (this.byte() !== 0) {
      if (this.pos - inicio > 1_000_000) throw new Error("kiwi: string longa");
    }
    return new TextDecoder().decode(this.dados.subarray(inicio, this.pos - 1));
  }
  varuint64(): number {
    let resultado = 0n;
    let shift = 0n;
    for (;;) {
      const b = this.byte();
      if (shift === 56n) {
        resultado |= BigInt(b) << 56n;
        return Number(resultado);
      }
      resultado |= BigInt(b & 0x7f) << shift;
      shift += 7n;
      if (!(b & 0x80)) return Number(resultado);
    }
  }
  float(): number {
    // Byte 0 sozinho = 0.0; senão 4 bytes LE rotacionados 23.
    if (this.dados[this.pos] === 0) {
      this.pos++;
      return 0;
    }
    const rotacionado =
      (this.byte() |
        (this.byte() << 8) |
        (this.byte() << 16) |
        (this.byte() << 24)) >>>
      0;
    const bits = ((rotacionado << 23) | (rotacionado >>> 9)) >>> 0;
    const buf = new DataView(new ArrayBuffer(4));
    buf.setUint32(0, bits);
    return buf.getFloat32(0);
  }
}

export function codificarSchema(schema: SchemaKiwi): Uint8Array {
  const indice = new Map(schema.definicoes.map((d, i) => [d.nome, i]));
  const w = new Escritor();
  w.varuint(schema.definicoes.length);
  for (const def of schema.definicoes) {
    w.texto(def.nome);
    w.byte(KIND[def.tipo]);
    w.varuint(def.campos.length);
    for (const campo of def.campos) {
      w.texto(campo.nome);
      const tipoId = TIPOS_BASE[campo.tipo] ?? indice.get(campo.tipo);
      if (tipoId === undefined)
        throw new Error(`kiwi: tipo desconhecido ${campo.tipo}`);
      w.varint(tipoId);
      w.byte(campo.array ? 1 : 0);
      w.varuint(campo.valor);
    }
  }
  return w.resultado();
}

export function decodificarSchema(dados: Uint8Array): SchemaKiwi {
  const r = new Leitor(dados);
  const total = r.varuint();
  if (total > 100_000) throw new Error("kiwi: definições demais");
  const brutas: {
    nome: string;
    tipo: DefinicaoKiwi["tipo"];
    campos: { nome: string; tipoId: number; array: boolean; valor: number }[];
  }[] = [];
  for (let i = 0; i < total; i++) {
    const nome = r.texto();
    const kind = r.byte();
    const tipo = KIND_POR_ID[kind];
    if (!tipo) throw new Error(`kiwi: kind inválido ${kind}`);
    const campos = [];
    const nCampos = r.varuint();
    for (let j = 0; j < nCampos; j++) {
      campos.push({
        nome: r.texto(),
        tipoId: r.varint(),
        array: r.byte() !== 0,
        valor: r.varuint(),
      });
    }
    brutas.push({ nome, tipo, campos });
  }
  return {
    definicoes: brutas.map((def) => ({
      nome: def.nome,
      tipo: def.tipo,
      campos: def.campos.map((c) => ({
        nome: c.nome,
        tipo:
          BASE_POR_ID.get(c.tipoId) ??
          brutas[c.tipoId]?.nome ??
          (() => {
            throw new Error(`kiwi: tipoId inválido ${c.tipoId}`);
          })(),
        ...(c.array ? { array: true } : {}),
        valor: c.valor,
      })),
    })),
  };
}

function definicao(schema: SchemaKiwi, nome: string): DefinicaoKiwi {
  const def = schema.definicoes.find((d) => d.nome === nome);
  if (!def) throw new Error(`kiwi: definição ${nome} não existe`);
  return def;
}

function codificarValor(
  w: Escritor,
  schema: SchemaKiwi,
  tipo: TipoKiwi,
  valor: ValorKiwi,
) {
  switch (tipo) {
    case "bool":
      return w.byte(valor ? 1 : 0);
    case "byte":
      return w.byte(valor as number);
    case "int":
      return w.varint(valor as number);
    case "uint":
      return w.varuint(valor as number);
    case "float":
      return w.float(valor as number);
    case "string":
      return w.texto(valor as string);
    case "int64": {
      const v = BigInt(Math.trunc(valor as number));
      return w.varuint64(Number((v << 1n) ^ (v >> 63n)));
    }
    case "uint64":
      return w.varuint64(valor as number);
  }
  const def = definicao(schema, tipo);
  if (def.tipo === "enum") {
    const membro =
      typeof valor === "number"
        ? valor
        : def.campos.find((c) => c.nome === valor)?.valor;
    if (membro === undefined) throw new Error(`kiwi: enum ${tipo}=${valor}`);
    return w.varuint(membro);
  }
  const objeto = valor as Record<string, ValorKiwi>;
  if (def.tipo === "struct") {
    for (const campo of def.campos) {
      if (!(campo.nome in objeto))
        throw new Error(`kiwi: struct ${tipo} sem ${campo.nome}`);
      const valorCampo = objeto[campo.nome];
      if (valorCampo === undefined)
        throw new Error(`kiwi: struct ${tipo} sem ${campo.nome}`);
      codificarCampo(w, schema, campo, valorCampo);
    }
    return;
  }
  for (const campo of def.campos) {
    const valorCampo = objeto[campo.nome];
    if (valorCampo === undefined) continue;
    w.varuint(campo.valor);
    codificarCampo(w, schema, campo, valorCampo);
  }
  w.varuint(0);
}

function codificarCampo(
  w: Escritor,
  schema: SchemaKiwi,
  campo: CampoKiwi,
  valor: ValorKiwi,
) {
  if (campo.array && campo.tipo === "byte" && valor instanceof Uint8Array) {
    w.varuint(valor.length);
    for (const b of valor) w.byte(b);
    return;
  }
  if (campo.array) {
    const itens = valor as ValorKiwi[];
    w.varuint(itens.length);
    for (const item of itens) codificarValor(w, schema, campo.tipo, item);
  } else {
    codificarValor(w, schema, campo.tipo, valor);
  }
}

export function codificarMensagem(
  schema: SchemaKiwi,
  tipoRaiz: string,
  valor: ValorKiwi,
): Uint8Array {
  const w = new Escritor();
  codificarValor(w, schema, tipoRaiz, valor);
  return w.resultado();
}

function decodificarValor(
  r: Leitor,
  schema: SchemaKiwi,
  tipo: TipoKiwi,
  profundidade: number,
): ValorKiwi {
  if (profundidade > 200) throw new Error("kiwi: aninhamento demais");
  switch (tipo) {
    case "bool":
      return r.byte() !== 0;
    case "byte":
      return r.byte();
    case "int":
      return r.varint();
    case "uint":
      return r.varuint();
    case "float":
      return r.float();
    case "string":
      return r.texto();
    case "uint64":
      return r.varuint64();
    case "int64": {
      const n = BigInt(r.varuint64());
      return Number((n >> 1n) ^ -(n & 1n));
    }
  }
  const def = definicao(schema, tipo);
  if (def.tipo === "enum") {
    const v = r.varuint();
    return def.campos.find((c) => c.valor === v)?.nome ?? v;
  }
  const objeto: Record<string, ValorKiwi> = {};
  if (def.tipo === "struct") {
    for (const campo of def.campos)
      objeto[campo.nome] = decodificarCampo(r, schema, campo, profundidade);
    return objeto;
  }
  for (;;) {
    const id = r.varuint();
    if (id === 0) return objeto;
    const campo = def.campos.find((c) => c.valor === id);
    if (!campo) throw new Error(`kiwi: campo ${id} desconhecido em ${tipo}`);
    objeto[campo.nome] = decodificarCampo(r, schema, campo, profundidade);
  }
}

function decodificarCampo(
  r: Leitor,
  schema: SchemaKiwi,
  campo: CampoKiwi,
  profundidade: number,
): ValorKiwi {
  if (!campo.array)
    return decodificarValor(r, schema, campo.tipo, profundidade + 1);
  const total = r.varuint();
  if (total > 100_000_000) throw new Error("kiwi: array grande demais");
  if (campo.tipo === "byte") {
    const bytes = new Uint8Array(total);
    for (let i = 0; i < total; i++) bytes[i] = r.byte();
    return bytes;
  }
  const itens: ValorKiwi[] = [];
  for (let i = 0; i < total; i++)
    itens.push(decodificarValor(r, schema, campo.tipo, profundidade + 1));
  return itens;
}

export function decodificarMensagem(
  schema: SchemaKiwi,
  tipoRaiz: string,
  dados: Uint8Array,
): ValorKiwi {
  return decodificarValor(new Leitor(dados), schema, tipoRaiz, 0);
}
