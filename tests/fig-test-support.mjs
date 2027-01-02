import { deflateRawSync } from "node:zlib";

export function makeFigContainer({
  version,
  schema,
  message,
  extraChunks,
  messageChunk,
}) {
  const parts = [
    deflateRawSync(schema),
    messageChunk ?? deflateRawSync(message),
    ...extraChunks,
  ];
  const chunks = parts.flatMap((part) => {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(part.byteLength);
    return [length, part];
  });
  const header = Buffer.alloc(12);
  header.write("fig-kiwi", 0, "ascii");
  header.writeUInt32LE(version, 8);
  return new Uint8Array(Buffer.concat([header, ...chunks]));
}

export function rawZstdFrame(payload) {
  if (payload.length > 255) throw new Error("fixture too large");
  const header = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, payload.length]);
  const block = Buffer.alloc(3);
  block.writeUIntLE((payload.length << 3) | 1, 0, 3);
  return new Uint8Array(Buffer.concat([header, block, Buffer.from(payload)]));
}
