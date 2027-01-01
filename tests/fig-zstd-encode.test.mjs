import { expect, test } from "bun:test";
import { decompress } from "fzstd";
import { decompressFigZstd } from "../src/emit/fig-zstd.ts";
import { encodeFigZstdRaw } from "../src/emit/fig-zstd-encode.ts";

const limits = {
  maxOutputBytes: 300000,
  maxWindowBytes: 131072,
  maxBlocks: 10,
  maxEncodedBytes: 400000,
};
test("frames Zstandard raw preservam conteúdo nos limites de cabeçalho e bloco", () => {
  for (const size of [0, 1, 255, 256, 65791, 65792, 131072, 131073, 262144]) {
    const input = Uint8Array.from({ length: size }, (_, i) => (i * 37) % 256);
    const encoded = encodeFigZstdRaw(input, limits);
    expect(encoded.ok).toBe(true);
    expect(decompress(encoded.bytes)).toEqual(input);
    expect(decompressFigZstd(encoded.bytes, limits)).toEqual({
      ok: true,
      bytes: input,
    });
  }
});
test("não aloca frame quando janela, bloco ou tamanho excedem os limites", () => {
  const input = new Uint8Array(2048);
  for (const [settings, code] of [
    [{ ...limits, maxEncodedBytes: 100 }, "FIG_ZSTD_ENCODED_LIMIT"],
    [{ ...limits, maxOutputBytes: 100 }, "FIG_INFLATED_LIMIT"],
    [{ ...limits, maxWindowBytes: 512 }, "FIG_ZSTD_WINDOW_LIMIT"],
    [{ ...limits, maxWindowBytes: 1024, maxBlocks: 1 }, "FIG_ZSTD_BLOCK_LIMIT"],
  ]) {
    const result = encodeFigZstdRaw(input, settings);
    expect(result).toEqual({ ok: false, code });
  }
});
