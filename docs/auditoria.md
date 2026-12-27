# Auditoria — comparador com gabarito, gates e mutação

Referência: issue #4 (briefingjs como extensão dos sistemas de
build). Este documento descreve a metade de emissão/comparação:
`src/core/theme.ts`, `src/core/security.ts`, `src/emit/emit.ts`,
`src/compare/compare.ts` e os testes em `tests/briefingjs.test.mjs`
(`bun test tests/briefingjs.test.mjs`).

## Princípio: buildar código junto do Figma

O build normal do site acontece de fato — HTML/CSS/JS vanilla,
Vite+TanStack+Nitro ou outro motor — e o artefato dele é **saída
preservada**. O briefingjs não substitui, desvia nem quebra esse
build: ele emite os artefatos Figma **ao lado** e registra os dois
lados no `briefingjs-manifest.json` (`engine.artifacts` com
path/bytes/sha256 do artefato do motor + `artifacts` Figma).
`emitAll` recusa escrever dentro da pasta de saída do motor.

O **gabarito** é capturado do site buildado de verdade (artefato do
motor servido, captura renderizada por rota/breakpoint/tema/estado)
e sai como artefato separado (`gabarito.json`). Bundle não é
gabarito de si mesmo; gabarito sem proveniência de build real vira
limitação no relatório.

## Camadas de verdade

1. **Verdade renderizada (gabarito)** — DOM, computed style, texto,
   retângulo real e assets servidos pelo build normal.
2. **Bundle-grafo** — o que o motor/entendimento emitiu: nós com
   identidade estável, componente, rota, token, asset.
3. **Prova `.txt`** — relato legível, conferido contra as camadas
   acima, nunca verdade sozinho.
4. **`.fig` decodificado** — arquivo relido pelo codec (`lerFig`),
   nó a nó e paint a paint. Round-trip é consistência interna.
5. **Figma real** — importação de verdade (plugin/API/manual
   declarado com artefato salvo). Provado no lab html em
   2026-12-26 ([https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html](https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html));
   manifesto e comparador registram `figmaRealEvidence` e
   `thisEmissionReimported: false` — a prova histórica não
   reimporta a emissão atual, e o gate segue em limitação.

## Theme como entidade

`buildTheme(bundle|grafo, cssSources?)` produz
`{tokens: [{name, valueLight, valueDark, origin, uses, modes,
originKnown, originEvidence}], counts, sanity}` com
`origin ∈ project | library | untokenized`:

- com CSS fonte: declarado no CSS do projeto = `project`;
  declarado só em biblioteca (ex.: `node_modules/`) ou presente no
  bundle e ausente de todo CSS fornecido = `library`
  (contaminação presumida, evidência escrita);
- sem CSS fonte: origem presumida, `originKnown: false`;
- cor literal em estilo sem `var()` = token `untokenized`
  (`literal:#hex`), separado do theme.

Sanidade (`validateTheme`) não é teto mágico: a contagem precisa
bater com **declarados na fonte, dedupe por nome e uso real**.
`1269 claras / 1269 escuras` sem origem comprovada e sem uso
reprova com explicação — varredura de variável de biblioteca não é
sistema de design. Biblioteca contada no theme também reprova;
sem fonte mas com uso que sustenta, vira limitação declarada.

## Emissão

`emitAll(bundle, graph, gabarito, outDir, opts?)` grava
`bundle-grafo.json`, `gabarito.json` (separado, quando fornecido),
`theme.json`, `prova.txt`, `briefing.fig`, `paleta/`
(`exportarPaleta`: figma-colors, aco, sketchpalette, svg, pdf,
jpg quando dá), `relatorio.md`, `relatorio.pdf` e
`briefingjs-manifest.json`, reusando a base real de
`old/builder/src` (`gerarFig`, `gerarProva`, `exportarPaleta`,
`gerarRelatorio/Pdf`) por import dinâmico. Sem bundle antigo, o
grafo é adaptado (`graphToOldBundle`) sem inventar o que não há.

O manifesto registra ainda os **paints do `.fig`** decodificados
(`inspectFigPaints`): total, sólidos/imagem/gradiente, quantos
referenciam variável (`boundToVariable`) e quantos são cor
literal. Hoje o schema do emissor não tem campo de vínculo no
Paint, então o número honesto é `boundToVariable: 0` — paleta
catalogada, não ligada; trocar o modo não recolore o desenho. O
comparador transforma isso em limitação, não em silêncio.

## Comparadores e gates

`compareAll(gabarito, graph, figBytes?, opts?)` devolve
`CompareReport {ok, gates, findings, summary, figmaReal}` e
`renderCompareMarkdown(report)` gera o relatório acionável: nó,
rota, breakpoint, campo, esperado, obtido e onde corrigir.
Cada comparador tem gate `pass | fail | limitation` com tolerância
escrita:

| Comparador          | O que confere                                                                   | Tolerância                  |
| ------------------- | ------------------------------------------------------------------------------- | --------------------------- |
| geometria           | x/y/largura/altura, contenção, transbordo, vazamento de frame                   | ±2px, sem vazamento novo    |
| texto               | conteúdo normalizado                                                            | igual após espaços          |
| estilo              | subconjunto emitido, normalizando cor/unidade/shorthand                         | igual normalizado           |
| cor-token-theme     | token do nó, valor por modo, contagens e origem do theme                        | igual; sanidade do theme    |
| imagem-svg          | hash, dimensões                                                                 | hash igual, ±2px            |
| componente          | nome genérico (Li/Div/Link/…) reprova; mestre/instância; mestre fixo vs mediana | nome semântico              |
| contagens           | nós/componentes/imagens/SVGs, id duplicado, nó faltando/sobrando                | igual ao gabarito           |
| screenshot          | diff por seção/breakpoint, regiões ligadas a nós                                | canal ±8/255, ≤0,1% pixels  |
| equivalencia-stacks | mesmo site entre stacks: textos/imagens/tokens/geometria/contagens              | ±2px, contagens ≤5%         |
| fig-decodificado    | `.fig` relido: decode, paints ligados vs literais                               | round-trip ≠ Figma real     |
| figma-real          | importação real declarada                                                       | sem ela: limitation + frase |

Tolerância de cada gate é declarada com justificativa em
`COMPARE_TOLERANCES` (`src/compare/compare.ts`) e sai no relatório;
achado traz nó, rota, breakpoint, seção, estado, campo, esperado,
obtido, diferença quantificada e onde corrigir, ordenado por
gravidade (falha, limitação, aviso).

`ok` = nenhum gate `fail`. Limitação não é passe disfarçado: fica
no relatório com o motivo.

## Mutação obrigatória

`mutations()` gera fixtures douradas com erro plantado e
`runMutations()` prova que cada uma é pega apontando o nó:
card esticado, texto trocado, token trocado, contagem absurda
`1269/1269`, nome genérico, imagem trocada, frame vazando e
mestre fixo fingindo sistema. Se a mutação passa, quem falhou foi
o validador. Os testes rodam as oito a cada execução.
`extraMutations()` cobre o resto do desenho — texto transbordando,
estilo divergente/ausente, src de imagem trocado, nó faltando, id
duplicado, sobreposição indevida entre irmãos e seção inflada — e
`equivalenceMutations()` prova a equivalência entre stacks e o
diff de screenshot, incluindo os casos que têm que passar (mesmo
site com ids de outro framework; render igual).

## Segurança

`scanArtifacts(artefatos, assets?, opts?)` varre o que vai ser
entregue atrás de chave AWS, token GitHub, chave privada PEM,
Bearer, senha em URL, `.env` vazado e atribuição de segredo —
achado traz tipo, arquivo, linha e tamanho, **nunca o valor**.
Placeholder (`<...>`, `${...}`, `process.env`) não é achado.
Também varre JWT, chave Stripe, token Slack, chave de API Google e
token npm, e binário (`.fig`) entra na varredura de
`scanArtifacts` — segredo colado em byte binário não escapa.
Asset sem origem/licença conhecida bloqueia redistribuição
(`checkAssetLicenses` bloqueante por padrão, `redistributionGate()`
diz o que pode sair da máquina; origem "unknown"/desconhecida não
conta, e `redistributable: false` bloqueia mesmo com origem
conhecida; `unknownAsset: "warning" | "ignore"` rebaixa só o
desconhecido, de forma declarada). A classificação é por evidência
(declarado em `sites[].assets[]`, arquivo do projeto achado em
disco, gerado, embutido, remoto, fonte só referenciada, sistema,
desconhecido) — formato de URL não inventa origem, e
`background-image`/`@font-face`/famílias usadas são coletados.
`emitAll` emite em quarentena e varre o conjunto completo
incluindo manifesto/bundles/gabarito/compare-report, enxergando o
decodificado (`.fig` via `lerFig`, `.aco` UTF-16BE, PDF `Tj`
desescapado e juntado, JPG pela fonte e pelo metadado), com
`security.scannedPaths` conferido contra o emitido;
`failOnSecret` é bloqueante por padrão e achado bloqueante não
deixa artefato no destino (CLI sai 1; `validate` varre o conjunto
existente e também sai 1). Texto de contraste é redigido antes de
ir pro relatório.

## Equivalência entre stacks e screenshot

`compareStacks(html, tanstack)` é a régua dos labs: mesmo site,
bundle equivalente, divergência é bug. O casamento é semântico
(rota/breakpoint + texto/imagem/componente/seção), não por id de
caminho DOM, que muda entre frameworks. Textos, imagens e tokens
de projeto têm que ser os mesmos; geometria do par semântico
±2px; contagens dentro de 5% declarado; token de biblioteca a
mais numa stack é contaminação divergente. Na prova do PR #8 os
labs reais ainda divergem (nós 2396×3177, theme 13×1670, nomes
genéricos) e o comparador reprova apontando onde — equivalência
provada dos labs continua aberta, ver
`docs/issue-4-checklist.md`.

`diffScreenshots(par)` compara renders (RGBA ou PNG decodificado
pelo decoder próprio `src/core/png.ts`) por seção/breakpoint:
canal ±8/255, até 0,1% dos pixels divergentes, regiões agrupadas
e ligadas aos nós que intersectam a região. O pipeline captura
screenshot de viewport nos drivers Playwright/CDP e alimenta par
de **determinismo rotulado** (mesma tela, duas capturas — prova
repetibilidade, não fidelidade site × export; artefato em
`screenshots/` e resumo no manifesto); renders externos
declarados em `screenshotRenders` entram como site × export. Sem
render nenhum, o gate `screenshot` fica `limitation` declarada —
nunca passe disfarçado. O gate `prova-txt` parseia as declarações
da prova emitida contra gabarito/grafo (validate lê o arquivo,
não regenera; ausência é limitação) e o `.fig` decodificado é
conferido nó a nó com `fig-node-map.json` guid→graphId:
não-casado é limitação nomeada, divergência de nó casado reprova.

## Matriz de compatibilidade com evidência

Compatibilidade declarada precisa de evidência atual:
`generateCompatibilityMatrix(fixtures)` (`src/core/contracts.ts`)
gera a matriz de fixtures declaradas e rebaixa sozinha a célula
sem prova dentro da janela declarada (90 dias): "proved" sem
evidência vira "unproved", com evidência velha/sem data vira
"declared", sempre com o motivo escrito. O retrato gerado mora em
`docs/COMPATIBILIDADE.md`.

## Limitações declaradas desta rodada

- **Figma real**: provado no lab html em 2026-12-26; nenhuma
  camada aqui reimporta automaticamente a emissão atual no Figma
  — round-trip/estrutural é o piso, reimportação registrada é a
  prova da emissão.
- Paints ainda não ligados a variáveis (schema sem boundVariables
  no emissor atual) — contado e reportado, não escondido.
- A base de emissão é `old/builder/src` via import dinâmico,
  compilada junto em `dist/old/`; o bin instalado emite nos
  labs vanilla e TanStack+Nitro (prova em `docs/arquitetura.md`).
- Diff de screenshot é alimentado pelo determinismo da captura e
  por renders externos declarados; sem render externo, fidelidade
  site × export segue limitação. CSS
  exportado do Figma entra quando a camada Figma real rodar.
  Comparador de estilo cobre o subconjunto que a emissão promete,
  sem fingir o resto.
- Equivalência dos labs reais (html×tanstack) ainda reprova pelas
  divergências apontadas acima; checklist completo da issue #4 em
  `docs/issue-4-checklist.md`.
