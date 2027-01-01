import { expect, test } from "bun:test";
import {
  analyzeLucideEntry,
  analyzeLucideIcon,
} from "../src/libs/lucide-source.ts";

const entry = `export { default as Loader2, default as LoaderCircle } from './icons/loader-circle.mjs'; export { default as Search } from './icons/search.mjs';`;
const icon = `import createLucideIcon from '../createLucideIcon.mjs';
const __iconData={name:'loader-circle',size:24,node:[['path',{d:'M21 12a9 9 0 1 1-6-8',key:'one'}],['circle',{cx:'11',cy:'11',r:'8',key:'two'}]],aliases:['loader-2']};
const LoaderCircle=createLucideIcon(__iconData); export { __iconData, LoaderCircle as default };`;

test("resolve aliases pelo export real e extrai geometria literal sem executar código", () => {
  const mapped = analyzeLucideEntry("/pkg/dist/esm/lucide-react.mjs", entry, [
    "Loader2",
    "Search",
  ]);
  expect(mapped).toMatchObject({
    ok: true,
    exports: [
      { name: "Loader2", specifier: "./icons/loader-circle.mjs" },
      { name: "Search", specifier: "./icons/search.mjs" },
    ],
  });
  const result = analyzeLucideIcon(
    "/pkg/dist/esm/icons/loader-circle.mjs",
    icon,
  );
  expect(result.icon.component).toEqual({
    file: "/pkg/dist/esm/icons/loader-circle.mjs",
    symbol: "LoaderCircle",
    start: icon.indexOf("LoaderCircle=createLucideIcon"),
  });
  expect(result).toMatchObject({
    ok: true,
    icon: {
      name: "loader-circle",
      size: 24,
      nodes: [
        {
          tag: "path",
          attributes: [
            expect.objectContaining({
              name: "d",
              value: "M21 12a9 9 0 1 1-6-8",
            }),
          ],
        },
        {
          tag: "circle",
          attributes: expect.arrayContaining([
            expect.objectContaining({ name: "cx", value: "11" }),
            expect.objectContaining({ name: "r", value: "8" }),
          ]),
        },
      ],
    },
  });
});

test("não deduz caminho pelo nome e reprova export ambíguo", () => {
  expect(analyzeLucideEntry("/p.mjs", entry, ["Inexistente"])).toMatchObject({
    ok: false,
    code: "LUCIDE_EXPORT_UNRESOLVED",
  });
  expect(
    analyzeLucideEntry(
      "/p.mjs",
      `${entry} export {default as Search} from './evil.mjs'`,
      ["Search"],
    ),
  ).toMatchObject({ ok: false, code: "LUCIDE_EXPORT_AMBIGUOUS" });
});

test("rejeita dados dinâmicos, fábrica não importada e atributos não vetoriais", () => {
  expect(
    analyzeLucideIcon(
      "/icon.mjs",
      icon.replace("d:'M21 12a9 9 0 1 1-6-8'", "d:execute()"),
    ),
  ).toMatchObject({ ok: false, code: "LUCIDE_ICON_UNSUPPORTED" });
  expect(
    analyzeLucideIcon(
      "/icon.mjs",
      icon.replace(
        "import createLucideIcon from '../createLucideIcon.mjs';",
        "",
      ),
    ),
  ).toMatchObject({ ok: false, code: "LUCIDE_ICON_UNSUPPORTED" });
  expect(
    analyzeLucideIcon("/icon.mjs", icon.replace("key:'one'", "onClick:'evil'")),
  ).toMatchObject({ ok: false, code: "LUCIDE_ICON_UNSUPPORTED" });
});
