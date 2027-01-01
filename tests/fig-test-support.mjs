import { deflateRawSync } from "node:zlib";

export function makeFigContainer({ version, schema, message, extraChunks }) {
  const parts = [
    deflateRawSync(schema),
    deflateRawSync(message),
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
