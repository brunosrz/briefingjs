# Prova — remoção do `old/` e reescrita em `src/` (PR #13)

> Documento histórico. A base do PR #57 também removeu a implementação versionada; esta prova não demonstra a reconstrução atual. Os testes citados aqui seguiam o modelo
> antigo de tela por combinação e foram removidos em 2026-12-28 na
> refatoração componentes-primeiro (issue #4); testes voltam via TDD.

## Contenção estrutural contra o `old/` da branch base

Método: shingles de 5 tokens do arquivo novo contidos no arquivo
antigo correspondente (`old/builder/src/{browser,capture,types}.ts`
em `origin/fix/fig-layout-geometry`), com identificadores
normalizados para `ID` (estrutura, não nome). Antes = primeira
versão do PR #13, reprovada pela Reina (browser 96%, model 91%,
capture 82% pelo método dela; pelo método daqui, 89,7% / 94,3% /
71,4%). Depois = reescrita estrutural desta rodada.

| Módulo                   | Antes (estrutural) | Depois (estrutural) | Depois (cru) |
| ------------------------ | ------------------ | ------------------- | ------------ |
| `src/capture/browser.ts` | 89,7%              | 16,8%               | 5,4%         |
| `src/capture/capture.ts` | 71,4%              | 21,5%               | 4,7%         |
| `src/core/model.ts`      | 94,3%              | 33,6%               | 8,4%         |

Arquitetura nova: browser com transporte unificado e funções
page-side serializadas; capture como pipeline em estágios com
coletor de imagens e carregador de CSS separados; model com
vocabulário fechado, primitivos compartilhados e composição por
extensão.

## Campos em português

Modelo serializado inteiro em inglês (`screens`, `root`, `rect`,
`children`, `theme.light/dark/defaultMode`, `project.name`, …),
artefatos em inglês (`proof.txt`, `palette/`, `report.md`,
`bundle-graph.json`, `reference.json`), arquivos e identificadores
renomeados (`proof-check.ts`, `validate-proof.mjs`,
`lab-equivalence.mjs`, `capture.test.mjs`, `security-gates.test.mjs`).
Nome de eixo do site (`data-tema="claro"`) continua reconhecido na
entrada; o valor interno é `light`/`dark`. Referências a `old/`
zeradas em código e docs.

## Validação local

- `tsc --noEmit` limpo; `bun run lint` (biome + prettier) verde.
- `scons test`: 143 testes bun + bin compilado, 0 falhas.
- `scons install` ok, bin instalado responde.
- `scons build-check`: ver corpo do PR (html + tanstack +
  equivalência).
