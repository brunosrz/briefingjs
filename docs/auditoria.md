# Auditoria — comparador com gabarito, gates e mutação

## Ordem de geração — componentes primeiro, página única por último (2026-12-28)

Modelo vigente (issue #4): **detecta** framework, builder e libs pelos
contratos TypeScript (`src/frameworks/`, `src/builders/`, `src/libs/`,
tipos em `src/vtypes/`); **gera componentes e variantes primeiro**
(componente reativo como o Playground é uma seção com variantes por
aba/estado, não páginas regeneradas); **paleta como variáveis/modes**
ligadas em todos os nós, sem cor solta; **idioma dentro da página**
(variável de texto + auto-layout absorvendo diferença de tamanho);
**animações do código** (Motion ou o sistema que for: duração, easing,
spring, gatilho) viram **troca de variante com Smart Animate** e
actions do Figma; **página única por último** por rota — uma só,
com os componentes e os 3 frames (mobile, tablet e pc) organizados
nela, frames montados com instâncias (Bruno, 2026-12-28). Tema não
gera página nem frame, idioma não gera página nem frame, opção de
componente não gera página nem frame; breakpoint só separa frame
dentro da página única. Nomes de pastas/arquivos do export só
em inglês (`briefingjs.fig`, `palette/`, `report.md`, `proof.txt`).

Estado honesto: esta ordem é o desenho aprovado em 2026-12-28 e os
checks dela na issue #4 seguem **em aberto** — a `src/` ainda emite
pelo modelo antigo (tela por combinação, as 35 telas), aposentado
como modelo, e a refatoração entra em um único PR no topo da stack,
commit a commit em TDD. A suíte de testes do modelo antigo foi
removida nesse primeiro commit; teste novo entra vermelho antes do
código. Prova de fidelidade continua sendo o Figma real da emissão
atual, clicando tema, idioma e aba na página única, com veredito de
animação separado do de frame — teste verde não prova export.

Referência: issue #4 (briefingjs como extensão dos sistemas de
build). Este documento descreve a metade de emissão/comparação:
`src/core/theme.ts`, `src/core/security.ts`, `src/emit/emit.ts` e
`src/compare/compare.ts`. Os testes citados ao longo do documento
seguiam o modelo antigo e foram removidos em 2026-12-28; a auditoria
do modelo novo ganha testes TDD commit a commit.

## Princípio: buildar código junto do Figma

O build normal do site acontece de fato — HTML/CSS/JS vanilla,
Vite+TanStack+Nitro ou outro motor — e o artefato dele é **saída
preservada**. O briefingjs não substitui, desvia nem quebra esse
build: ele emite os artifacts Figma **ao lado** e registra os dois
lados no `briefingjs-manifest.json` (`engine.artifacts` com
path/bytes/sha256 do artefato do motor + `artifacts` Figma).
`emitAll` recusa escrever dentro da pasta de saída do motor.

O **gabarito** é capturado do site buildado de verdade (artefato do
motor servido, captura renderizada por rota e breakpoint, com tema,
idioma e estado como mode/variável/variante dentro da página)
e sai como artefato separado (`reference.json`). Bundle não é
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
   declared com artefato salvo). Provado no lab html em
   2026-12-26 ([https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html](https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html));
   manifesto e comparador registram `figmaRealEvidence` e
   `thisEmissionReimported: false` — a prova histórica não
   reimporta a emissão atual, e o gate segue em limitação.

## Theme como entidade

`buildTheme(bundle|grafo, cssSources?)` produz
`{tokens: [{name, valueLight, valueDark, origin, uses, modes,
originKnown, originEvidence}], counts, sanity}` com
`origin ∈ project | library | untokenized`:

- com CSS fonte: declared no CSS do projeto = `project`;
  declared só em biblioteca (ex.: `node_modules/`) ou presente no
  bundle e ausente de todo CSS fornecido = `library`
  (contaminação presumida, evidência escrita);
- sem CSS fonte: origem presumida, `originKnown: false`;
- cor literal em estilo sem `var()` = token `untokenized`
  (`literal:#hex`), separado do theme.

Sanidade (`validateTheme`) não é teto mágico: a count precisa
bater com **declareds na fonte, dedupe por nome e uso real**.
`1269 claras / 1269 escuras` sem origem comprovada e sem uso
reprova com explicação — varredura de variável de biblioteca não é
sistema de design. Biblioteca contada no theme também reprova;
sem fonte mas com uso que sustenta, vira limitação declared.

## Emissão

`emitAll(bundle, graph, gabarito, outDir, opts?)` grava
`bundle-graph.json`, `reference.json` (separado, quando fornecido),
`theme.json`, `proof.txt`, `briefingjs.fig`, `palette/`
(figma-colors, aco, sketchpalette, svg, pdf, jpg quando dá),
`report.md`, `report.pdf` e `briefingjs-manifest.json`, tudo
emitido de `src/emit/` e `src/core/` sem base externa.

O manifesto registra ainda os **paints do `.fig`** decodificados
(`inspectFigPaints`): total, sólidos/imagem/gradiente, quantos
referenciam variável (`boundToVariable`) e quantos são cor
literal. Hoje o schema do emissor não tem campo de vínculo no
Paint, então o número honesto é `boundToVariable: 0` — paleta
catalogada, não ligada; trocar o mode não recolore o desenho. O
comparador transforma isso em limitação, não em silêncio.

## Comparadores e gates

`compareAll(gabarito, graph, figBytes?, opts?)` devolve
`CompareReport {ok, gates, findings, summary, figmaReal}` e
`renderCompareMarkdown(report)` gera o relatório acionável: nó,
rota, breakpoint, campo, expected, obtido e onde corrigir.
Cada comparador tem gate `pass | fail | limitation` com tolerância
escrita:

| Comparador          | O que confere                                                                   | Tolerância                  |
| ------------------- | ------------------------------------------------------------------------------- | --------------------------- |
| geometria           | x/y/largura/altura, contenção, transbordo, vazamento de frame                   | ±2px, sem vazamento novo    |
| texto               | conteúdo normalizado                                                            | igual após espaços          |
| estilo              | subconjunto emitido, normalizando cor/unidade/shorthand                         | igual normalizado           |
| cor-token-theme     | token do nó, valor por mode, contagens e origem do theme                        | igual; sanidade do theme    |
| imagem-svg          | hash, dimensões                                                                 | hash igual, ±2px            |
| componente          | nome genérico (Li/Div/Link/…) reprova; mestre/instância; mestre fixo vs mediana | nome semântico              |
| contagens           | nós/componentes/imagens/SVGs, id duplicado, nó faltando/sobrando                | igual ao gabarito           |
| screenshot          | diff por seção/breakpoint, regiões ligadas a nós                                | canal ±8/255, ≤0,1% pixels  |
| equivalencia-stacks | mesmo site entre stacks: texts/imagens/tokens/geometria/contagens               | ±2px, contagens ≤5%         |
| fig-decodificado    | `.fig` relido: decode, paints ligados vs literais                               | round-trip ≠ Figma real     |
| figma-real          | importação real declared                                                        | sem ela: limitation + frase |

Tolerância de cada gate é declared com justificativa em
`COMPARE_TOLERANCES` (`src/compare/compare.ts`) e sai no relatório;
achado traz nó, rota, breakpoint, seção, estado, campo, expected,
obtido, diferença quantificada e onde corrigir, ordenado por
gravidade (falha, limitação, aviso).

`ok` = nenhum gate `fail`. Limitação não é passe disfarçado: fica
no relatório com o motivo.

## Mutação obrigatória

`mutations()` gera fixtures douradas com erro plantado e
`runMutations()` prova que cada uma é pega apontando o nó:
card esticado, texto trocado, token trocado, count absurda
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

`scanArtifacts(artifacts, assets?, opts?)` varre o que vai ser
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
desconhecido, de forma declared). A classificação é por evidência
(declared em `sites[].assets[]`, arquivo do projeto achado em
disco, gerado, embutido, remoto, fonte só referenciada, sistema,
desconhecido) — formato de URL não inventa origem, e
`background-image`/`@font-face`/famílias usadas são coletados.
`emitAll` emite em quarantine e varre o conjunto completo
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
±2px; contagens dentro de 5% declared; token de biblioteca a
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
declareds em `screenshotRenders` entram como site × export. Sem
render nenhum, o gate `screenshot` fica `limitation` declared —
nunca passe disfarçado. O gate `proof-txt` parseia as declarações
da prova emitida contra gabarito/grafo (validate lê o arquivo,
não regenera; ausência é limitação) e o `.fig` decodificado é
conferido nó a nó com `fig-node-map.json` guid→graphId:
não-casado é limitação nomeada, divergência de nó casado reprova.
Determinismo repetido também é gate, não só aviso: com
`capture.determinism.repeat` declarado (lab html, repetição curta
do CI), cada screen é capturada de novo em página/contexto novo —
mesmas condições iniciais, sem herdar estado persistido da
primeira — e o `validate-proof` reprova se a repetição não rodar,
não cobrir todas as screens ou a assinatura divergir.

## Matriz de compatibilidade com evidência

Compatibilidade declared precisa de evidência atual:
`generateCompatibilityMatrix(fixtures)` (`src/core/contracts.ts`)
gera a matriz de fixtures declareds e rebaixa sozinha a célula
sem prova dentro da janela declared (90 dias): "proved" sem
evidência vira "unproved", com evidência velha/sem data vira
"declared", sempre com o motivo escrito. O retrato gerado mora em
`docs/COMPATIBILIDADE.md`.

## Limitações declareds desta rodada

- **Figma real**: provado no lab html em 2026-12-26; nenhuma
  camada aqui reimporta automaticamente a emissão atual no Figma
  — round-trip/estrutural é o piso, reimportação registrada é a
  prova da emissão.
- Paints ainda não ligados a variáveis (schema sem boundVariables
  no emissor atual) — contado e reportado, não escondido.
- A emissão vive em `src/emit/`; o bin instalado emite nos
  labs vanilla e TanStack+Nitro (prova em `docs/arquitetura.md`).
- Diff de screenshot é alimentado pelo determinismo da captura e
  por renders externos declareds; sem render externo, fidelidade
  site × export segue limitação. CSS
  exportado do Figma entra quando a camada Figma real rodar.
  Comparador de estilo cobre o subconjunto que a emissão promete,
  sem fingir o resto.
- Equivalência dos labs reais (html×tanstack) ainda reprova pelas
  divergências apontadas acima; checklist completo da issue #4 em
  `docs/issue-4-checklist.md`.
