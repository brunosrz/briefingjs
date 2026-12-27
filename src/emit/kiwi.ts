// Codec Kiwi: o formato binário que o .fig usa por dentro.
// Um schema descreve enum/struct/message; a mensagem é gravada
// contra esse schema, sem nomes de campo nos bytes.
//
// Resumo do formato (é isto que precisa continuar estável):
// - inteiro sem sinal: LEB128 de 7 bits por byte, bit alto = continua;
// - inteiro com sinal: zigzag antes do LEB128;
// - 64 bits: oito bytes de 7 bits e, se precisar, um nono byte inteiro;
// - texto: UTF-8 terminado em NUL;
// - float: bits do float32 rotacionados, expoente na frente, e o
//   valor zero ocupando um único byte;
// - message: pares (id do campo, valor) fechados por id 0;
// - struct: todos os campos, na ordem do schema, sem ids;
// - enum: o valor numérico do membro, como inteiro sem sinal.

/** Tipo de um campo: um dos primitivos ou o nome de outra definição. */
export type KiwiType =
  | "bool"
  | "byte"
  | "int"
  | "uint"
  | "float"
  | "string"
  | "int64"
  | "uint64"
  | string; // name de outra definição

export interface KiwiField {
  name: string;
  type: KiwiType;
  /** Ausente e `false` significam a mesma coisa: campo escalar. */
  array?: boolean;
  /** Id do campo numa message; valor do membro num enum. */
  value: number;
}

export interface KiwiDefinition {
  name: string;
  type: "enum" | "struct" | "message";
  fields: KiwiField[];
}

export interface KiwiSchema {
  definitions: KiwiDefinition[];
}

export type KiwiValue =
  | boolean
  | number
  | string
  | Uint8Array // field byte[]
  | KiwiValue[]
  | { [field: string]: KiwiValue };

// No schema binário, primitivo é id negativo e definição é o índice
// dela na lista (0, 1, 2...). A ordem desta tabela é o formato.
const PRIMITIVE_IDS: ReadonlyMap<string, number> = new Map([
  ["bool", -1],
  ["byte", -2],
  ["int", -3],
  ["uint", -4],
  ["float", -5],
  ["string", -6],
  ["int64", -7],
  ["uint64", -8],
]);
const PRIMITIVE_BY_ID: ReadonlyMap<number, string> = new Map(
  [...PRIMITIVE_IDS].map(([name, id]) => [id, name]),
);

// Código de cada tipo de definição no schema binário, pela posição.
const DEFINITION_KINDS = ["enum", "struct", "message"] as const;

const MAX_DEFINITIONS = 100_000;
const MAX_ARRAY_LENGTH = 100_000_000;
const MAX_TEXT_BYTES = 1_000_000;
const MAX_DEPTH = 200;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Acumulador de bytes com capacidade que dobra quando enche. */
class ByteSink {
  private buffer = new Uint8Array(256);
  private length = 0;

  private reserve(extra: number): void {
    if (this.length + extra <= this.buffer.length) return;
    let capacity = this.buffer.length;
    while (capacity < this.length + extra) capacity *= 2;
    const grown = new Uint8Array(capacity);
    grown.set(this.buffer.subarray(0, this.length));
    this.buffer = grown;
  }

  pushByte(value: number): void {
    this.reserve(1);
    this.buffer[this.length++] = value & 0xff;
  }

  pushBytes(values: Uint8Array): void {
    this.reserve(values.length);
    this.buffer.set(values, this.length);
    this.length += values.length;
  }

  /** LEB128 de 32 bits: o valor é truncado para uint32 antes. */
  pushVarUint(value: number): void {
    let remaining = value >>> 0;
    for (;;) {
      const chunk = remaining & 0x7f;
      remaining >>>= 7;
      if (remaining === 0) {
        this.pushByte(chunk);
        return;
      }
      this.pushByte(chunk | 0x80);
    }
  }

  pushVarInt(value: number): void {
    const signed = value | 0;
    this.pushVarUint(((signed << 1) ^ (signed >> 31)) >>> 0);
  }

  /**
   * Variante de 64 bits do Kiwi: até oito grupos de 7 bits; sobrando
   * o byte mais alto, ele vai inteiro num nono byte. A entrada é um
   * `number`, então valores acima de 2^53 já chegam arredondados.
   */
  pushVarUint64(value: number): void {
    let remaining = BigInt(Math.trunc(value)) & 0xffff_ffff_ffff_ffffn;
    for (let group = 0; group < 8; group++) {
      const chunk = Number(remaining & 0x7fn);
      remaining >>= 7n;
      if (remaining === 0n) {
        this.pushByte(chunk);
        return;
      }
      this.pushByte(chunk | 0x80);
    }
    this.pushByte(Number(remaining & 0xffn));
  }

  pushText(value: string): void {
    // NUL no meio encerraria o texto na leitura: ele não é gravado.
    this.pushBytes(textEncoder.encode(value.replaceAll("\0", "")));
    this.pushByte(0);
  }

  pushFloat(value: number): void {
    // Rotacionar os bits 23 casas põe o expoente no byte baixo.
    // Expoente zero (zero e subnormal) vira um byte só, e na volta
    // isso lê como 0 — é o comportamento do formato real.
    const view = new DataView(new ArrayBuffer(4));
    view.setFloat32(0, value);
    const bits = view.getUint32(0);
    const rotated = ((bits >>> 23) | (bits << 9)) >>> 0;
    if ((rotated & 0xff) === 0) {
      this.pushByte(0);
      return;
    }
    for (let shift = 0; shift < 32; shift += 8)
      this.pushByte(rotated >>> shift);
  }

  finish(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

/** Cursor de leitura sobre os bytes, com erro em leitura além do fim. */
class ByteSource {
  private offset = 0;
  private readonly data: Uint8Array;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  readByte(): number {
    const value = this.data[this.offset];
    if (value === undefined) throw new Error("kiwi: fim inexpected");
    this.offset++;
    return value;
  }

  readVarUint(): number {
    let result = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = this.readByte();
      // Deslocamento mascarado em 5 bits, como o JS faz com `<<`:
      // um sexto byte (shift 35) entra deslocado de 3, fechando o
      // uint32 por cima em vez de estourar para um número maior.
      result |= (byte & 0x7f) << (shift & 31);
      if ((byte & 0x80) === 0) return result >>> 0;
      if (shift > 28) throw new Error("kiwi: varuint longo demais");
    }
  }

  readVarInt(): number {
    const encoded = this.readVarUint();
    return (encoded >>> 1) ^ -(encoded & 1);
  }

  readVarUint64(): number {
    let result = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const byte = this.readByte();
      if (shift === 56n) {
        // Nono byte: entra inteiro, sem bit de continuação.
        return Number(result | (BigInt(byte) << 56n));
      }
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return Number(result);
    }
  }

  readText(): string {
    const start = this.offset;
    while (this.readByte() !== 0) {
      if (this.offset - start > MAX_TEXT_BYTES)
        throw new Error("kiwi: string longa demais");
    }
    return textDecoder.decode(this.data.subarray(start, this.offset - 1));
  }

  readFloat(): number {
    if (this.data[this.offset] === 0) {
      this.offset++;
      return 0;
    }
    let rotated = 0;
    for (let shift = 0; shift < 32; shift += 8)
      rotated |= this.readByte() << shift;
    const bits = (((rotated >>> 0) << 23) | ((rotated >>> 0) >>> 9)) >>> 0;
    const view = new DataView(new ArrayBuffer(4));
    view.setUint32(0, bits);
    return view.getFloat32(0);
  }
}

/**
 * Índice de definições por nome. Em nome repetido vale a primeira
 * definição, que é quem uma busca linear encontraria.
 */
function indexDefinitions(
  schema: KiwiSchema,
): ReadonlyMap<string, KiwiDefinition> {
  const byName = new Map<string, KiwiDefinition>();
  for (const definition of schema.definitions)
    if (!byName.has(definition.name)) byName.set(definition.name, definition);
  return byName;
}

function requireDefinition(
  byName: ReadonlyMap<string, KiwiDefinition>,
  name: string,
): KiwiDefinition {
  const definition = byName.get(name);
  if (!definition) throw new Error(`kiwi: definição ${name} não existe`);
  return definition;
}

/** Grava o schema na forma binária que vai embutida no arquivo. */
export function encodeSchema(schema: KiwiSchema): Uint8Array {
  // Referência a outra definição grava o índice dela; em nome
  // repetido, o índice que fica é o da última ocorrência.
  const indexByName = new Map<string, number>();
  schema.definitions.forEach((definition, index) => {
    indexByName.set(definition.name, index);
  });

  const sink = new ByteSink();
  sink.pushVarUint(schema.definitions.length);
  for (const definition of schema.definitions) {
    sink.pushText(definition.name);
    const kind = DEFINITION_KINDS.indexOf(definition.type);
    sink.pushByte(Math.max(kind, 0));
    sink.pushVarUint(definition.fields.length);
    for (const field of definition.fields) {
      sink.pushText(field.name);
      const typeId =
        PRIMITIVE_IDS.get(field.type) ?? indexByName.get(field.type);
      if (typeId === undefined)
        throw new Error(`kiwi: kind desconhecido ${field.type}`);
      sink.pushVarInt(typeId);
      sink.pushByte(field.array ? 1 : 0);
      sink.pushVarUint(field.value);
    }
  }
  return sink.finish();
}

// Definição como sai da leitura, ainda com id numérico nos campos.
interface RawDefinition {
  name: string;
  kind: number;
  fields: { name: string; typeId: number; isArray: boolean; value: number }[];
}

/** Lê o schema binário de volta para a forma em objetos. */
export function decodeSchema(bytes: Uint8Array): KiwiSchema {
  const source = new ByteSource(bytes);
  const total = source.readVarUint();
  if (total > MAX_DEFINITIONS)
    throw new Error("kiwi: definições demais no schema");

  // Primeiro passo guarda o id numérico do tipo de cada campo: o
  // nome da definição referenciada só se resolve com a lista toda.
  const raw: RawDefinition[] = [];
  for (let i = 0; i < total; i++) {
    const name = source.readText();
    const kind = source.readByte();
    if (DEFINITION_KINDS[kind] === undefined)
      throw new Error(`kiwi: kind de definição inválido ${kind}`);
    const fields: RawDefinition["fields"] = [];
    const fieldCount = source.readVarUint();
    for (let j = 0; j < fieldCount; j++) {
      fields.push({
        name: source.readText(),
        typeId: source.readVarInt(),
        isArray: source.readByte() !== 0,
        value: source.readVarUint(),
      });
    }
    raw.push({ name, kind, fields });
  }

  return {
    definitions: raw.map((definition) => ({
      name: definition.name,
      // O kind já foi validado na leitura acima.
      type: DEFINITION_KINDS[definition.kind] as KiwiDefinition["type"],
      fields: definition.fields.map((field) => {
        const typeName =
          PRIMITIVE_BY_ID.get(field.typeId) ?? raw[field.typeId]?.name;
        if (typeName === undefined)
          throw new Error(`kiwi: id de kind inválido ${field.typeId}`);
        const decoded: KiwiField = {
          name: field.name,
          type: typeName,
          value: field.value,
        };
        // `array` só aparece quando é verdade, para o objeto lido
        // ser igual ao que foi gravado e regravar nos mesmos bytes.
        if (field.isArray) decoded.array = true;
        return decoded;
      }),
    })),
  };
}

type DefinitionIndex = ReadonlyMap<string, KiwiDefinition>;

function writeValue(
  sink: ByteSink,
  byName: DefinitionIndex,
  type: KiwiType,
  value: KiwiValue,
): void {
  switch (type) {
    case "bool":
      sink.pushByte(value ? 1 : 0);
      return;
    case "byte":
      sink.pushByte(value as number);
      return;
    case "int":
      sink.pushVarInt(value as number);
      return;
    case "uint":
      sink.pushVarUint(value as number);
      return;
    case "float":
      sink.pushFloat(value as number);
      return;
    case "string":
      sink.pushText(value as string);
      return;
    case "uint64":
      sink.pushVarUint64(value as number);
      return;
    case "int64": {
      // Zigzag em BigInt e volta para `number` antes de gravar:
      // é o arredondamento que o formato sempre teve nesta casa.
      const signed = BigInt(Math.trunc(value as number));
      sink.pushVarUint64(Number((signed << 1n) ^ (signed >> 63n)));
      return;
    }
  }

  const definition = requireDefinition(byName, type);
  if (definition.type === "enum") {
    const member =
      typeof value === "number"
        ? value
        : definition.fields.find((field) => field.name === value)?.value;
    if (member === undefined)
      throw new Error(`kiwi: membro de enum desconhecido ${type}=${value}`);
    sink.pushVarUint(member);
    return;
  }

  const record = value as { [field: string]: KiwiValue };
  if (definition.type === "struct") {
    for (const field of definition.fields) {
      const fieldValue = record[field.name];
      if (fieldValue === undefined)
        throw new Error(`kiwi: struct ${type} sem o field ${field.name}`);
      writeField(sink, byName, field, fieldValue);
    }
    return;
  }

  // Message: só os campos presentes, na ordem do schema (não na do
  // objeto), cada um precedido do id, e um 0 fechando.
  for (const field of definition.fields) {
    const fieldValue = record[field.name];
    if (fieldValue === undefined) continue;
    sink.pushVarUint(field.value);
    writeField(sink, byName, field, fieldValue);
  }
  sink.pushVarUint(0);
}

function writeField(
  sink: ByteSink,
  byName: DefinitionIndex,
  field: KiwiField,
  value: KiwiValue,
): void {
  if (!field.array) {
    writeValue(sink, byName, field.type, value);
    return;
  }
  if (field.type === "byte" && value instanceof Uint8Array) {
    sink.pushVarUint(value.length);
    sink.pushBytes(value);
    return;
  }
  const items = value as KiwiValue[];
  sink.pushVarUint(items.length);
  for (const item of items) writeValue(sink, byName, field.type, item);
}

/** Codifica um valor contra a definição raiz indicada. */
export function encodeMessage(
  schema: KiwiSchema,
  rootType: string,
  value: KiwiValue,
): Uint8Array {
  const sink = new ByteSink();
  writeValue(sink, indexDefinitions(schema), rootType, value);
  return sink.finish();
}

function readValue(
  source: ByteSource,
  byName: DefinitionIndex,
  type: KiwiType,
  depth: number,
): KiwiValue {
  if (depth > MAX_DEPTH) throw new Error("kiwi: aninhamento demais");
  switch (type) {
    case "bool":
      return source.readByte() !== 0;
    case "byte":
      return source.readByte();
    case "int":
      return source.readVarInt();
    case "uint":
      return source.readVarUint();
    case "float":
      return source.readFloat();
    case "string":
      return source.readText();
    case "uint64":
      return source.readVarUint64();
    case "int64": {
      const encoded = BigInt(source.readVarUint64());
      return Number((encoded >> 1n) ^ -(encoded & 1n));
    }
  }

  const definition = requireDefinition(byName, type);
  if (definition.type === "enum") {
    const memberValue = source.readVarUint();
    // Valor sem membro conhecido volta como número, sem perder dado.
    return (
      definition.fields.find((field) => field.value === memberValue)?.name ??
      memberValue
    );
  }

  const record: { [field: string]: KiwiValue } = {};
  if (definition.type === "struct") {
    for (const field of definition.fields)
      record[field.name] = readField(source, byName, field, depth);
    return record;
  }

  for (;;) {
    const fieldId = source.readVarUint();
    if (fieldId === 0) return record;
    const field = definition.fields.find(
      (candidate) => candidate.value === fieldId,
    );
    if (!field)
      throw new Error(`kiwi: field ${fieldId} desconhecido em ${type}`);
    record[field.name] = readField(source, byName, field, depth);
  }
}

function readField(
  source: ByteSource,
  byName: DefinitionIndex,
  field: KiwiField,
  depth: number,
): KiwiValue {
  if (!field.array) return readValue(source, byName, field.type, depth + 1);
  const total = source.readVarUint();
  if (total > MAX_ARRAY_LENGTH) throw new Error("kiwi: array grande demais");
  if (field.type === "byte") {
    const bytes = new Uint8Array(total);
    for (let i = 0; i < total; i++) bytes[i] = source.readByte();
    return bytes;
  }
  const items: KiwiValue[] = [];
  for (let i = 0; i < total; i++)
    items.push(readValue(source, byName, field.type, depth + 1));
  return items;
}

/** Decodifica os bytes contra a definição raiz indicada. */
export function decodeMessage(
  schema: KiwiSchema,
  rootType: string,
  bytes: Uint8Array,
): KiwiValue {
  const byName = indexDefinitions(schema);
  return readValue(new ByteSource(bytes), byName, rootType, 0);
}
