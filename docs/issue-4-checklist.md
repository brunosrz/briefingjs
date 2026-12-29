# Issue #4 — checklist item a item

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

Retrato em 2026-12-26 sobre a branch `feat/contratos-detect`
(commit base `7530b9e`, PR #8 aberto, sem merge) mais a área
comparador/segurança/contratos/docs desta rodada. Trabalho de
outros agentes em paralelo na mesma branch **não** está contado
aqui até ser validado. Item só é `[x]` com evidência apontada
(arquivo/teste/prova registrada); sem evidência, é `[~]` parcial,
`[ ]` aberto ou `[?]` decisão do Bruno. Nada aqui é promessa:
**Figma real: PROVADO em 2026-12-26** (lab html, https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html).

Legenda: `[x]` feito com evidência · `[~]` parcial (o que falta
está escrito) · `[ ]` aberto · `[?]` decisão do Bruno (padrão
seguro aplicado enquanto não decide).

## §1 Conceito — extensão dos sistemas de build

- [x] Motor builda o site intacto e o briefingjs builda Figma
      junto, na mesma rodada — `src/builders/nitro.ts`
      (`buildProduction`/`buildFigmaArtifacts`), `src/emit/emit.ts`
      recusa escrever na saída do motor; prova nos labs html e
      tanstack registrada no PR #8 e em `docs/arquitetura.md`.
- [x] Foco do primeiro pacote: HTML/CSS/JS vanilla e
      Vite+TanStack+Nitro — labs `labs/html` e `labs/tanstack` com
      site; demais labs ainda só README/package.json.
- [~] Vale pra qualquer stack com sistema de build — detecta
  nitro/vite/next/nuxt/astro/sveltekit/angular/html
  (`src/detect/detect.ts`, `BuilderId` em
  `src/core/contracts.ts`), mas só vanilla e Vite+Nitro têm
  encaixe provado; o resto é runner genérico. Matriz em
  `docs/COMPATIBILIDADE.md`.
- [ ] Caminho de volta Figma → código a partir do espelho — não
      implementado nesta rodada.
- [x] Código como fonte da verdade, Figma como espelho —
      desenho e comparador com gabarito (`src/compare/compare.ts`).

## Arquitetura e escopo (fechado em 26/12/2026)

- [x] Pacote npm único `briefingjs`, bin global, sem
      `@briefingjs/*` — `package.json` (`bin`, `exports` por builder).
- [x] Detecção do motor + encaixe por import dinâmico —
      `src/detect/detect.ts`, `src/builders/{nitro,vite,next}.ts`.
- [x] Módulos com fronteira limpa (`cli|core|builders|detect|
emit|compare`) — `src/`; contratos em `src/core/contracts.ts`.
- [ ] Extensões navegador/VS Code/Figma em `extensions/` — fora
      do escopo agora, pasta não criada (correto pelo desenho).
- [x] Nome briefingjs (briefing ao contrário, a partir do
      código) — renomeação no PR #5, comentário na issue.
- [x] Código antigo removido; captura e emissão refeitas em
      `src/capture/` e `src/emit/` (PR #13).

## §2 O flagra — problemas que tinham que sumir

- [x] "Não havia build real" — build normal roda de verdade e o
      artefato de produção é servido pra captura (`.output` no
      tanstack, pasta intacta no vanilla); prova PR #8.
- [~] "Prova validava o arquivo contra si mesmo" — gabarito
  separado + comparadores + `.fig` decodificado são camadas
  distintas (`docs/auditoria.md`); **importação no Figma real
  continua não provada** e o relatório diz isso literalmente.
- [x] "Validador aceitava 1269/1269" — theme com origem/uso e
      sanidade que reprova sem fonte/dedupe/uso
      (`src/core/theme.ts`, mutação `count-absurda-1269`,
      `tests/briefingjs.test.mjs`).
- [x] "Prova nem media o site (fetch)" — captura renderizada com
      navegador exigido sobre o artefato de produção; sem navegador,
      falha alto (`captureProduction` em `src/builders/nitro.ts`).
- [~] "Componente era só parecia" (Li/Link/Div…) — comparador
  reprova nome genérico apontando o nó (77 achados html / 64
  tanstack na prova do PR #8), mas a detecção ainda é por
  repetição de subárvore; identidade semântica da fonte é aberta.
- [~] "Paleta catalogada, não ligada" — paints literais × ligados
  são contados no manifesto e viram limitação no comparador
  (`inspectFigPaints`); na base `7530b9e`, `boundToVariable: 0`.
- [~] Animações/transições capturadas — longhands no computed e,
  desde o PR empilhado sobre o #46, shorthand `transition:`/
  `animation:` expandido na cascata sem navegador (equivalência
  provada em `tests/capture-properties.test.mjs` e no CSS real dos
  labs); movimento no `.fig`/Figma real segue sem prova.
- [ ] Traduções (PT/EN) capturadas — `themes`/`locales` na config
      são aceitos e declareds, captura multi-tema/idioma não roda.
- [ ] Monaco/xterm/PDF renderizados no export — sem prova nesta
      rodada (conteúdo JS pode sair vazio na captura).
- [~] Página por rota/tema/idioma/estado — rota `/` × 4
  breakpoints provada; rotas além de `/` só via config/`--rotas`;
  tema/idioma/estado abertos.
- [x] Lição "contador não é concorrente" — `docs/CONCORRENTES.md`
      corrigido, sem nome inventado.

## §3 Base aproveitável

- [x] Layout do emissor + captura Playwright + `--exigir-navegador`
      (PR #2), refeitos em `src/capture/` e `src/emit/`.
- [x] Codec `.fig` (Kiwi/ZIP pelo diretório central) com
      round-trip consistente — `src/emit/{kiwi,fig-file,fig-bundle}.ts`,
      `docs/FIG.md`. Ressalva: Figma real não provado.
- [x] Paleta exportada (figma-colors/aco/sketchpalette/svg/pdf/
      jpg) — `emitAll` grava `palette/`; teste em
      `tests/briefingjs.test.mjs`.
- [x] Relatório de análise `.md`/`.pdf` — `emitAll`.
- [x] Labs como régua: html e tanstack prontos e iguais em
      conteúdo; demais stacks aguardando (só README/package.json).
- [~] Plugin do Figma como caminho de importação — não provado
  no Figma real.

## §4 Encaixe no Nitro (tabela da issue)

- [x] Module `setup(nitro)` + plugin Vite com `.nitro` —
      `briefingjs()` em `src/builders/nitro.ts`.
- [~] Environments client/ssr/nitro aproveitados — dispara no
  hook `compiled` com `.output` pronto; environment próprio do
  briefingjs não existe.
- [~] Scan + `routing.sync()` lidos em vez de adivinhar rota —
  rotas do prerender lidas no plugin quando a config não declara;
  descoberta completa de rotas/handlers não provada.
- [~] Prerender como modelo — servimos o `.output` + navegador
  (hidratação), não só fetch SSR; crawl de links pra descobrir
  páginas não provado.
- [ ] `buildPlugins transform` anotando identidade na fonte —
      identidade hoje é rota+breakpoint+caminho DOM
      (`src/core/graph.ts`), sem instrumentação no código do usuário.
- [~] Manifesto como artefato do build — `briefingjs-manifest.json`
  na saída Figma e manifesto adicional ao lado do artefato no
  mode plugin; módulo virtual no `nitro.vfs` não usado.
- [~] "Figma" como alvo: `.output/figma/` — emite na pasta de
  saída configurada (`export/<nome>/` por padrão) na raiz
  intacto, não dentro de `.output/`.
- [ ] Hook `build:config` (sourcemap nó→fonte) — não usado.
- [ ] Dev watch/`dev:reload` re-export incremental — não feito.
- [ ] Externals trace lido — não feito.
- [x] Ressalva Vite+Nitro juntos (página/CSS moram no Vite) —
      é o encaixe provado no lab tanstack.
- [x] Falha isolada: erro do briefingjs não derruba o build do
      site salvo `failOnError` — provado no plugin (build exit 0,
      manifesto `failed`, PR #8).

## §5 Auditoria — comparador com gabarito

Camadas de verdade:

- [x] 1. Verdade renderizada (gabarito separado, build real
      servido) — `reference.json`, proveniência declared; gabarito
      sem proveniência de build vira limitação.
- [x] 2. Bundle JSON/grafo com identidade estável e proveniência
      — `src/core/graph.ts`, `BundleGraph` em contracts.
- [~] 3. Prova `.txt` conferida contra bundle/captura — prova é
  emitida e o comparador confere grafo×gabarito×`.fig`; conferência
  textual da prova contra o gabarito não é gate próprio.
- [~] 4. `.fig` decodificado nó a nó — decode + paints conferidos
  (`inspectFigPaints`, gate `fig-decodificado`); comparação
  nó a nó completa do `.fig` contra o grafo ainda é parcial.
- [ ] 5. Figma real (plugin/API/manual com artefato) — **não
      provado nesta rodada**; gate `figma-real` sempre limitation com
      a frase obrigatória.

Correções do desenho:

- [x] Gabarito é artefato separado, bundle não é gabarito de si.
- [x] Sanidade não é número mágico: count bate com fonte,
      dedupe, uso e origem ou reprova (theme e contagens).
- [x] Mutação obrigatória: 8 da issue pegas apontando o nó
      (`mutations()`/`runMutations()`, `tests/briefingjs.test.mjs`):
      card esticado, texto trocado, token trocado, 1269/1269, nome
      genérico, imagem trocada, frame vazando, mestre fixo.
- [x] Mutações extras: texto transbordando, estilo divergente/
      ausente, imagem src trocada, nó faltando, id duplicado,
      sobreposição indevida, seção inflada (`extraMutations()`,
      `tests/compare-area.test.mjs`).
- [~] Identidade estável ligando fonte→DOM→bundle→`.fig`→Figma —
  liga gabarito/grafo/comparador; fonte (instrumentação) e nó no
  Figma importado abertos.

Comparadores (gate + tolerância declared em `COMPARE_TOLERANCES`):

- [x] Geometria: x/y/largura/altura ±2px, contenção, transbordo,
      vazamento, sobreposição nova entre irmãos, seção inflada.
- [x] Texto: conteúdo normalizado; fonte/tamanho/peso/entrelinha/
      cor no gate estilo.
- [x] Estilo/CSS normalizado no subconjunto emitido; propriedade
      prometida ausente reprova.
- [x] Cor/token/theme: valor por mode, origem, uso, sanidade.
- [x] Imagem/SVG: hash, src, dimensões.
- [x] Componente/instância: nome genérico reprova, variante,
      mestre × mediana das instâncias.
- [x] Contagens plausíveis: componentes/imagens/SVGs/texts,
      id duplicado, nó faltando/sobrando.
- [x] Equivalência semântica entre stacks html×tanstack:
      `compareStacks()` casa por rota/breakpoint+texto/imagem/
      componente/seção (não por id), texts/imagens/tokens de projeto
      iguais, geometria ±2px, contagens dentro de 5% declared,
      divergência = falha acionável; mutações de equivalência em
      `runEquivalenceMutations()` + `tests/compare-area.test.mjs`.
      [~] Rodar sobre os bundles reais dos dois labs e zerar a
      divergência continua aberto: na prova do PR #8 os labs divergem
      (nós 2396×3177, theme 13×1670) e o comparador reprova — é o
      flagra funcionando, não equivalência provada.
- [x] Screenshot/diff por seção/breakpoint: `diffScreenshots()`
      com tolerância declared (canal ±8/255, ≤0,1% dos pixels),
      regiões divergentes ligadas aos nós responsáveis; sem render
      reproduzível, gate limitation declared. Captura no pipeline
      (Playwright/CDP) alimenta par de determinismo rotulado +
      renders externos declareds (`screenshotRenders`, PNG
      decodificado por decoder próprio); site × export sem render
      declared segue limitação.
- [x] Gates passa/falha/limitação com tolerância + justificativa
      escritas; relatório JSON + markdown ordenado por gravidade com
      nó, rota, breakpoint, seção, estado, expected, obtido, diferença
      e onde corrigir (`renderCompareMarkdown`).
- [~] Onde roda: CI/local rodam captura/bundle/prova/`.fig`/
  comparadores/mutação nos testes; diff de screenshot alimentado
  pelo determinismo da captura e por renders externos declareds;
  Figma real provado no lab html em 2026-12-26, reimportação de
  cada emissão manual/registrada.

Critério de pronto do comparador (§10):

- [ ] Labs comparados sem divergência inexplicada — divergências
      reais explicadas e apontadas (nome genérico, theme), mas não
      zeradas.
- [x] Mutações pegas uma a uma apontando o nó certo.
- [x] 1269/1269 explicado por origem/dedupe ou reprovado.
- [x] Relatório aponta o nó culpado, não placar bonito.
- [x] Evidência Figma real separada da emissão: lab html provado
      em 2026-12-26 com link no manifesto/comparador e
      `thisEmissionReimported: false` enquanto a emissão atual não
      for reimportada.

## §6 Captura com Playwright

- [~] Playwright dependência + Chromium instalação explícita +
  `briefingjs doctor` diagnostica; cache versionado/reuso entre
  projetos não provados. Sem postinstall mágico.
- [~] Espera por estabilidade de layout em vez de rede quieta —
  captura da base antiga assenta a página; critério formal de
  estabilidade com tolerância/janela declared não é gate.
- [ ] Animação congelada em estado final declared / região não
      determinística marcada — não provado.
- [~] Caixa de texto com quebra real, ordem de pintura, foco/hover
  como estado, mapa de limitação por nó (pseudo/shadow/iframe/
  canvas/clip/mask/filter/blend) — retângulo e texto reais sim;
  resto sem prova/gate.
- [x] Determinismo como prova (rodada repetida equivalente, CI com
      repetição curta) — lab html declara
      `capture.determinism.repeat` e o `validate-proof` reprova se
      a repetição não rodar, não cobrir todas as screens ou
      divergir (gate em `tools/validate-proof.mjs`, mutações em
      `tools/validate-proof.test.mjs`). A repetida roda em
      página/contexto novo: recarregar a mesma página herdava a
      aba persistida em localStorage e divergia sistematicamente
      nos estados do playground. Provado em 2026-12-27: 35/35
      screens repetidas, zero divergência. TanStack segue opt-in
      (repetição curta é só o html).
- [x] Fetch degradado só rotulado sem fidelidade — captura exige
      navegador e falha alto; `capture: "fetch"` fica declared no
      manifesto quando é o caso.

## §7 Theme como entidade

- [x] Origem/uso/mode por token; separação projeto/biblioteca/
      sem-token (`src/core/theme.ts`).
- [~] Formato canônico primeiro, exports derivados — `theme.json`
  - paleta derivada; JPG continua na paleta (fora do núcleo é
    desenho, não remoção feita).
- [~] Paint/texto/borda ligados às variáveis — na base `7530b9e`
  não ligados (0 boundVariables, contado e reportado).
- [~] Fonte com métrica conferida no render — família/tamanho/
  peso/entrelinha comparados; quebra de linha medida não é gate.

## §8 Segurança como fronteira

- [x] Varredura de segredo em artefato gerado
      (`src/core/security.ts`): AWS, GitHub, PEM, Bearer, senha em
      URL, `.env` vazado, atribuição de segredo, JWT, Stripe, Slack,
      Google API key, npm token; achado sem expor valor; binário
      (`.fig`) varrido por `scanArtifacts`. O `emitAll` varre o
      conjunto completo em quarentena (`assertScannedPaths`:
      varrido = emitido), com `.fig`/`.pdf`/`.aco`/`.jpg`, chunks
      de texto PNG (`tEXt`/`zTXt`/`iTXt`/`eXIf`), extensões GIF e
      chunks `EXIF`/`XMP ` WebP decodificados;
      entradas do `.fig` (imagem embutida `images/<sha1>`, meta.json)
      decodificadas junto, e o `merge` varre o `.fig` unido antes
      de escrever (bloqueante não grava).
- [x] Licença bloqueando redistribuição de asset sem origem:
      `checkAssetLicenses` bloqueante por padrão +
      `redistributionGate()`; origem "unknown"/desconhecida não conta;
      `redistributable: false` bloqueia mesmo com origem conhecida.
      [~] Ligar o gate no caminho de emissão/entrega (assets reais do
      pipeline) depende do emissor passar os assets.
- [x] Matriz de compatibilidade gerada de fixture com evidência:
      `generateCompatibilityMatrix()` + `renderCompatibilityMarkdown()`
      em `src/core/contracts.ts`; célula sem prova recente (janela
      declared de 90 dias) desce de nível sozinha; retrato em
      `docs/COMPATIBILIDADE.md`, teste em
      `tests/compare-area.test.mjs`.

## §9 Manter / remover ou rebaixar / refazer

- [x] Manter: labs régua, codec Kiwi/`.fig`, núcleo de emissão,
      testes/fixtures, docs, captura com navegador como gabarito,
      palette/relatório/prova regenerados do modelo.
- [~] Manter plugin do Figma — sem prova no Figma real.
- [x] Rebaixar: orquestração externa como motor, detecção
      heurística como verdade, fetch como caminho normal, validador
      por regex como auditoria, CLI como entrada principal (CLI é
      init/doctor/build/validate sobre o build real).
- [~] Componente por repetição genérico como identidade —
  rebaixado a provisório e reprovado pelo comparador; substituto
  semântico aberto.
- [x] Refazer: núcleo agnóstico com contratos, encaixe fino
      Nitro/Vite, bundle-graph versionado com proveniência/identidade,
      gabarito separado, comparador com mutação e equivalência entre
      stacks, theme do modelo canônico.
- [~] Orquestração dos labs (SConstruct/prova) pela arquitetura
  nova — provas rodaram via CLI/bin nos labs; SConstruct continua
  existindo como canivete do repo.
- [?] Lista final manter/remover/refazer aprovada pelo Bruno —
  nada foi apagado; aprovação final é dele.

## §10 Fases por PR

- [~] PR 0 contratos/schemas/fixtures/mutações — contratos,
  schema da config, fixtures e mutações existem; ADR formal e
  números medidos como documento próprio, não.
- [x] PR 1 encaixe Nitro mínimo provado em build/prerender —
      plugin + hook `compiled` provados no lab (PR #8).
- [x] PR 2 núcleo agnóstico: bundle-graph versionado com
      identidade e proveniência consumindo o encaixe.
- [x] PR 3 gabarito separado + comparador com mutação obrigatória.
- [~] PR 4 emissão `.fig` conferida contra o gabarito — conferida
  por round-trip/paints/comparador; Figma real aberto.
- [~] PR 5 equivalência entre stacks — comparador semântico
  implementado e mutado; equivalência dos labs reais não zerada
  (divergências apontadas acima).
- [ ] Depois: estados/tema/idioma pelo caminho provado, prototype
      e transições — abertos, fora da primeira leva.
- [x] Corte da primeira leva respeitado: sem stack nova além da
      segunda prova, sem prototype/Smart Animate/inspetor como
      promessa, extensões fora do pacote.
- [~] Rollback/schema: `version: 1` em tudo e recusa legível de
  config inválida; migração de schema ainda não exercitada porque
  não houve mudança incompatível.

## §11 Perguntas abertas pro Bruno (padrão seguro aplicado)

- [?] 1. Lentidão adicional aceitável — padrão: opt-in, nada roda
  sozinho em build alheio.
- [?] 2. Emissão Figma falhar sem derrubar build — padrão: falha
  isolada declared; `failOnError` opt-in; CLI com comparador
  reprovado sai 1.
- [?] 3. Segundo motor provado depois de Nitro/Vite — aberto.
- [?] 4. Plugin oficial × complementar — padrão: complementar via
  pontos oficiais, sem fork.
- [?] 5. Instrumentação no código do usuário — padrão: nenhuma.
- [x] 6. Config: `briefingjs.json` + schema (fechado no §13).
- [?] 7. Janela de compatibilidade de schema — padrão: versionado,
  incompatível sobe versão com migração ou recusa legível.
- [?] 8. Lista manter/remover/refazer final — ver §9.
- [?] 9. Chromium: pacote com Playwright, navegador com
  instalação explícita e `doctor`.

## §12 Resumo da reunião

- [x] Build é compatibilidade com builder; briefingjs builda
      Figma junto do código.
- [x] Gabarito separado; bundle não é gabarito de si mesmo.
- [x] Sanidade sem número mágico; mutação obrigatória.
- [x] Base aproveitável rebaixada/regenerada, não apagada.
- [?] Decisão final, lista final e merge são do Bruno — PR #8
  aberto, sem merge.

## §13 Global fora do projeto e `briefingjs.json`

- [x] Global, fora do projeto brifado: não entra no
      `package.json`/`node_modules` dele; bin compilado instalado
      provado pelo symlink (commit `7530b9e`,
      `tests/compiled-bin.test.mjs`).
- [x] Executa código do projeto (roda o builder dele) e gera a
      exportação + `briefingjs.json` na raiz.
- [x] Primeira vez descobre sozinho e grava; depois lê a config e
      respeita override manual (`src/detect/detect.ts`).
- [x] JSON com schema (`briefingjs.schema.json`), chave
      desconhecida reprova, monorepo com `sites[]`.

## Comentários da issue

- [x] Renomeação makefig → Briefing/briefingjs (PR #5); onde a
      issue diz makefig, lê-se Briefing.
- [x] PR #8 implementou a entrega numa branch só, checks verdes,
      sem merge — estado registrado no comentário e no corpo do PR.
- [ ] Limitações do PR #8 continuam abertas até prova contrária:
      Figma real não provado; comparador reprova nomes genéricos e
      theme contaminado do tanstack; paints não ligados a variáveis
      na base `7530b9e`.

## Integração final (26/12/2026, noite)

- Componente semântico, theme sem contaminação e paints ligados a
  variáveis implementados e provados relendo o `.fig`.
- Rotas pelo motor, captura multi-tema/idioma/estado, estabilidade,
  determinismo e mapa de limitação por nó implementados.
- Lab html: 16 telas, comparador sem divergência de erro, theme
  13/13, 370 paints ligados a variável.
- Lab tanstack: build normal `.output` intacto + Figma junto, 16
  telas, comparador sem divergência de erro, theme 13/13 de projeto
  com 1663 variáveis de biblioteca separadas, 1258 paints ligados.
- Equivalência html×tanstack: texts, imagens, tokens e componentes
  batem; geometria/estilo divergem entre os labs reais (flagra do
  comparador, divergência dos labs, não equivalência zerada).
- Figma real: **importou, variáveis reprovadas** em 2026-12-26.
  Primeira rodada recusada ("Internal error during import",
  tipos do `colorVar` trocados). Segunda importou nos Rascunhos
  (16 frames, 5 componentes), mas painel Variáveis vazio e
  frames claro escuros: `key`/`assetRef` são endereço de
  biblioteca publicada, variável local é só `guid`. Corrigido
  no formato do exportador provado (FigCraft) + mode explícito
  por frame (`variableModeBySetMap`), regressão em
  `tests/theme.test.mjs`.
- Figma real, terceira rodada: variáveis/modes OK, **fundo
  reprovado pelo Bruno** — frame claro com fundo preto fixo do
  body/instância cobrindo o `#FAFAFA`. Causa: `fill`/`stroke`
  computados padrão de todo HTML (`rgb(0,0,0)`/`1px`) aplicados
  em qualquer tag, sobrescrevendo `background-color` e
  inventando borda. Corrigido: fill/stroke só em forma SVG,
  transparente sem paint, borda só com estilo+largura reais,
  casamento cor→token pelo mode da tela; regressão em
  `tests/theme.test.mjs`. Reimportação conferindo fundo
  claro/escuro pendente naquela rodada.
- Figma real, quarta rodada: fundo e variáveis OK, **tema
  invertido reprovado** — título branco no claro/preto no
  escuro, cards brancos nos dois modes. Causa: modelo capturado
  na tela clara emitido assumindo o padrão escuro, casamento só
  por valor (`#18181b`→`surface`, card literal). Corrigido:
  `temaModelo` na detecção, casamento por papel + par de modes,
  cor constante entre temas literal, texto com fundo vira
  frame+texto, contraste por mode no comparador (texto
  invisível = erro). Lab html: comparador sem divergência,
  título em `text`, cards em `surface`. Lab tanstack: 1 falha
  fiel à captura (aba do editor invisível no claro do próprio
  site).
- Figma real, quinta rodada: **PASSOU** em 2026-12-26 —
  https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html importado nos Rascunhos; título legível escuro no
  claro e claro no escuro, cards acompanhando o mode, troca de
  mode do frame recolorindo fundo+texts+cards, gráfico visível
  nos dois modes, coleção Theme com modes Claro/Escuro. Meta da
  issue fechada no implementável; resta merge do Bruno e
  decisões §11 nos padrões seguros.

- `.fig` unido multipágina (insight do Bruno, 2026-12-26): um
  arquivo só com uma página por lab/rota/stack, coleção única
  quando os tokens são os mesmos e coleções `Theme (página)`
  quando diferem, aviso ao passar de 3 páginas (limite do
  plano gratuito), CLI `briefingjs merge name=folder…` e
  conferência página a página relendo o arquivo
  (`src/emit/merged.ts`, regressão `tests/fig-merged.test.mjs`).
  Importação do unido no Figma real (Vectora) pendente.
