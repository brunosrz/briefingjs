# Arquitetura do briefingjs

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

> **Buildar o código JUNTO do Figma.** O motor de build do projeto
> (Nitro, Vite, Next, HTML puro...) continua funcionando como
> sempre: o build normal do site acontece de fato, o artefato
> normal (`.output/`, `dist/`, a pasta vanilla) sai **intacto**, e
> o briefingjs roda junto, na mesma rodada, usando o motor —
> buildando também para Figma como **saída adicional**. Nada aqui
> substitui, desvia ou quebra o build original. Se o briefingjs
> falhar, a falha é isolada e declared no manifesto; o build de
> produção não cai por causa dele, salvo pedido explícito
> (`failOnError`).

Foco do primeiro pacote: **HTML/CSS/JS vanilla** e
**Vite+TanStack+Nitro**. Os demais motores são detectados e rodam
pelo runner genérico (build + artefato servido), sem encaixe
próprio provado ainda — limitação declared, não promessa.

**Figma real provado no lab html em 2026-12-26** (quinta rodada:
[https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html](https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html)).
A prova é histórica daquele lab; cada emissão nova registra
`figmaRealEvidence` + `thisEmissionReimported: false` no manifesto
e no comparador, e o gate `figma-real` segue em limitação até a
emissão em questão ser reimportada e registrada.

## As peças

```text
briefingjs/                     pacote npm único, instalação global
  src/
    cli/        init / doctor / build / validate (bin briefingjs)
    core/       contracts.ts (contratos) + graph.ts (bundle-graph)
                theme.ts / security.ts (metade B)
    builders/   encaixe por motor: nitro.ts (plugin + runner +
                pipeline), vite.ts, next.ts
    detect/     descoberta do motor + briefingjs.json
    emit/       saída Figma (metade B)
    compare/    comparador com gabarito + mutação (metade B)
  briefingjs.schema.json        schema público da config
  labs/         régua multi-stack (html e tanstack prontos)
  src/capture/  captura (navegador, fetch, HTML, CSS)
```

Produto é **um pacote só** (`briefingjs`), global, fora do projeto
brifado: não entra no `package.json` dele nem polui o
`node_modules`. Ele executa código do projeto sim — roda o builder
dele e gera arquivos ali dentro: a exportação Figma e o
`briefingjs.json`. Módulos têm fronteira limpa pra separar em libs
no futuro movendo pasta, não refatorando. Extensões de
navegador/VS Code/Figma são pra depois, fora do pacote npm.

## Dois jeitos de rodar junto

### 1. CLI global (primário)

```bash
briefingjs build [pasta]     # build normal intacto + Figma junto
briefingjs init [pasta]      # descobre e grava briefingjs.json
briefingjs doctor [pasta]    # diagnóstico legível, exit code honesto
briefingjs validate [pasta]  # comparador sobre artifacts existentes
```

`build` faz, por site: descoberta/config → **build real do
projeto** (`bun run build` ou o gerenciador do projeto, ou
`buildCommand` da config) → sobe o **artefato de produção** →
captura o gabarito com navegador exigido → grafo → emissão Figma →
comparador. Vanilla não tem build: a pasta é o artefato e é
servida como está. `--sem-build` pula o build e captura do
artefato existente, declarando isso.

### 2. Plugin no motor (opt-in)

```ts
// vite.config.ts — exige o pacote resolvível no projeto
import { briefingjs } from "briefingjs";
export default defineConfig({
  plugins: [tanstackStart(), nitro(), briefingjs()],
});
```

`briefingjs()` é plugin Vite e carrega um module Nitro em
`.nitro`. Com Nitro, quem dispara é o hook `compiled` — depois do
prerender e do bundle do servidor, com o `.output` pronto: serve o
artefato intacto, captura, emite Figma na pasta de saída e grava
um `briefingjs.json` **ao lado** do artefato (arquivo adicional,
análogo ao `nitro.json`, sem tocar em nada que o motor emitiu).
Sem Nitro (Vite puro), dispara no `buildApp` com `order: "post"`.
Erro do briefingjs no plugin é isolado: manifesto com
`status: "failed"` + log legível, build do site sai 0 — salvo
`briefingjs({ failOnError: true })`.

## O que foi lido nos motores (fonte, não chute)

Clones rasos em `/tmp` durante o desenvolvimento:

- **nitrojs/nitro** @ `f247103a` (2026-12-25):
  - `src/types/module.ts` — module é `{ name?, setup(nitro) }`;
    entrada aceita também `{ nitro: module }`.
  - `src/build/vite/plugin.ts` — o plugin `nitro()` descobre
    modules de plugins Vite com `.nitro`
    (`flattenPlugins(...).filter(p => p.nitro)`) e instala no
    setup; plugin adicionado via hook `config` é ignorado pelo
    Vite (aviso no fonte) — por isso `briefingjs()` vai direto em
    `plugins`. Environments `client`/`ssr`/`nitro`; `buildApp`
    com `order: "post"` orquestra os environments.
  - `src/build/vite/prod.ts` — ordem real do build: environments
    client/ssr → assets → prerender → bundle do servidor →
    `nitro.close()` → hook **`compiled`** (awaited) → build info.
    Como `compiled` é awaited, erro ali derrubaria o `vite build`
    mesmo com o `.output` pronto — daí o isolamento de falha do
    nosso plugin ser obrigatório, não cortesia.
  - `src/types/hooks.ts` — `build:before`, `build:config`,
    `compiled`, `prerender:routes` (recebe `Set<string>`, pode
    mutar — nós só lemos), família `prerender:*`, `dev:*`.
  - `src/prerender/prerender.ts` — `prerender:routes` é chamado
    com o conjunto de rotas antes de gerar.
- **vitejs/vite** @ `744c1c3c` (2026-12-25):
  - `packages/vite/src/node/plugin.ts` — `apply`, `enforce`,
    `sharedDuringBuild`, `applyToEnvironment`, hooks com
    `{ order, handler }`.
  - `packages/vite/src/node/build.ts` — `buildApp`: hooks `pre`/
    normais, depois `config.builder.buildApp`, depois hooks
    `post`. É por isso que o `buildApp` post serve de gatilho no
    Vite puro e **não** pode ser o gatilho com Nitro (a ordem
    entre posts depende da ordem dos plugins; o `compiled` do
    Nitro é a garantia).

TanStack Start entra como framework sobre Vite+Nitro (o lab
`labs/tanstack` já traz `tanstackStart()` + `nitro()`); não há
encaixe específico de TanStack nesta rodada — quem builda é o
Vite+Nitro, e é nele que plugamos.

## Descoberta e `briefingjs.json`

Primeira vez sozinha, depois config. Sem `briefingjs.json`, a
descoberta varre a evidência no disco e grava o arquivo; com
arquivo, lê e **respeita o override manual** — descoberta nunca
sobrescreve o que o usuário escreveu. Config inválida falha com
erro legível listando todos os problemas de uma vez.

Ordem de evidência (`src/detect/detect.ts`): `angular.json` →
`next.config.*`/dep `next` → `nuxt.config.*` → `astro.config.*` →
`svelte.config.*` + `@sveltejs/kit` → `nitro.config.*` →
`vite.config.*` (com `nitro()`/import de `nitro/vite` = **Nitro**,
senão Vite) → deps `nitro`+`vite`/`vite` → `index.html` =
**html** (vanilla). Monorepo: se a raiz não é site, varre filhos e
`apps/`/`packages/`/`sites/` e monta `sites[]`; saída por site em
`output/<nome>/`.

```json
{
  "version": 1,
  "output": "export",
  "sites": [{ "name": "lab-tanstack", "root": ".", "builder": "nitro" }]
}
```

Campos: `sites[]` (`name`, `root`, `builder`, `routes`,
`breakpoints`, `themes`, `locales`, `buildCommand`,
`startCommand`, `outputDir`), `output`, e padrões de topo
(`builder`, `routes`, `breakpoints`, `themes`, `locales`) que os
sites herdam. Schema em `briefingjs.schema.json`; validação
própria em `validateConfig` (chave desconhecida reprova — erro de
digitação não passa calado).

## Contratos (`src/core/contracts.ts`)

A fronteira entre metade A (detect/builders/cli) e metade B
(emit/compare). Schema versionado (`version: 1` em todo artefato;
mudança incompatível sobe a versão com migração ou recusa legível):

- `BriefingConfig` / `SiteConfig` / `ResolvedSite`, `BuilderId`,
  `Breakpoint` (padrões mobile/tablet/wide/wide).
- `BundleGraph`: entidades `tela|no|componente|token|asset` com
  id estável, `name`, `provenance {source, builder, route?}`,
  edges `contem|instance-de|usa-token|usa-asset`, `theme`,
  `counts` e `manifest {builder, site, figmaReal: "not-proved",
generatedAt, routes, capture, counts, limitations}`.
- `Gabarito`: captura separada do artefato de produção
  (`screens` + `telas` anotadas com o id estável de cada nó, pra o
  comparador casar nó a nó), com `provenance` declarando que veio
  do build de produção servido.
- `CompareReport`/`Divergence`: gates por comparador, achados
  acionáveis (nó, rota, breakpoint, campo, expected, obtido, onde
  corrigir), `figmaRealNote` com a frase obrigatória.
- Taxonomia de erro: `BriefingError` com código estável
  (`CONFIG_INVALID`, `BUILDER_UNKNOWN`, `BUILD_FAILED`,
  `SERVE_TIMEOUT`, `BROWSER_MISSING`, `CAPTURE_FAILED`,
  `ARTIFACT_MISSING`, `EMIT_FAILED`, `COMPARE_FAILED`, ...) +
  mensagem legível + dica acionável.

Identidade estável (`src/core/graph.ts`): hash determinístico de
**rota + tamanho + caminho DOM** pra nó; tela é
`frame:rota@breakpoint`; componente/token/asset têm hash próprio.
Mesma página, mesmo nó, mesmo id entre rodadas — é a cola entre
gabarito, grafo, `.fig` e comparador. Não é identidade semântica
de fonte (isso exige instrumentação no build — pergunta aberta):
se o DOM muda de estrutura, o id muda junto, declaredmente.

## Runner de produção (`src/builders/`)

`buildProduction(site)` roda o build real e sobe o artefato;
`serveProduction(site)` só sobe; `captureProduction` captura com
navegador exigido (Playwright, senão Chromium do sistema via CDP —
sem navegador, falha alto, nada de fetch fingindo fidelidade);
`buildFigmaArtifacts` é a metade Figma da rodada (gabarito →
grafo → `emitAll` → `compareAll` → manifesto fundido).

| Builder                 | Build           | Artefato servido                                                             |
| ----------------------- | --------------- | ---------------------------------------------------------------------------- |
| nitro/nuxt              | `bun run build` | `node .output/server/index.mjs` (PORT/HOST), senão `.output/public` estático |
| vite                    | `bun run build` | `dist/` estático com fallback SPA                                            |
| html                    | — (vanilla)     | a própria pasta, intacta                                                     |
| next                    | `bun run build` | `next start` sobre `.next`, ou `out/` estático                               |
| astro/sveltekit/angular | `bun run build` | `.output/public`/`dist/`/`build/` quando existirem                           |

Override manual sempre ganha: `buildCommand`, `startCommand`
(PORT/HOST no ambiente) e `outputDir` na config. Artefato não
encontrado = `ARTIFACT_MISSING` legível, nunca servidor de
desenvolvimento disfarçado de produção. A captura vive em `src/capture/` (navegador, imagens) e
`src/core/` (componentes, biblioteca), sobre o artefato de
produção, não sobre dev server, que era o flagra da issue.

Theme com origem e uso: o pipeline lê o CSS fonte do projeto
(`collectCssSources`, sem `node_modules`/output) e classifica os
tokens do grafo (`enrichThemeFromCss`: declared no CSS do
projeto = `project`, uso = `var(--x)` no fonte) e passa as fontes
pro `emitAll`. Token sem declaração no fonte fica marcado como
origem não comprovada — é o que impede count absurda de passar
calada.

## Gabarito e comparador

Gabarito é artefato separado, capturado do site buildado de
verdade antes da emissão; bundle não é gabarito de si mesmo. O
comparador (metade B) confere gabarito × grafo × `.fig`
decodificado: geometria, texto, estilo normalizado, cor/token/
theme, imagem/SVG, componente/instância, contagens, diff de
screenshot por seção/breakpoint (o pipeline captura viewport nos
drivers Playwright/CDP e alimenta par de determinismo rotulado —
mesma tela, duas capturas — mais renders externos declareds em
`screenshotRenders`; regiões divergentes ligadas aos nós), gate
`proof-txt` parseando as declarações da prova emitida contra
gabarito/grafo sem regenerar (ausência = limitação), `.fig` nó a
nó estrutural com `fig-node-map.json` guid→graphId (não-casado =
limitação, divergência de casado = falha) e o gate Figma real em
limitação enquanto esta emissão não for reimportada. A emissão
roda em quarantine: varredura de segredo enxerga o decodificado
(`.fig` via `lerFig`, `.aco` UTF-16BE, PDF `Tj`, JPG fonte+
metadado) sobre o conjunto completo com `scannedPaths` conferido,
e achado bloqueante (segredo ou asset sem procedência declared
em `sites[].assets[]`) não promove artefato pro destino; CLI sai

1. `palette.jpg` é opt-in fora do núcleo. Cada gate declara tolerância e
   justificativa (`COMPARE_TOLERANCES`); o relatório é ordenado por
   gravidade e aponta nó, rota, breakpoint, seção, estado, expected,
   obtido, diferença e onde corrigir. Mutação plantada é obrigatória
   pra provar o validador: as 8 da issue, as extras (texto
   transbordando, estilo, sobreposição, seção inflada...) e as de
   equivalência/screenshot. `briefingjs build` sai com código 1
   quando o comparador reprova — o site buildou, o Figma saiu, e o
   gate vermelho é o relatório honesto, não falha escondida.

Equivalência entre stacks (`compareStacks`, labs html×tanstack):
mesmo site tem que gerar bundle equivalente e divergência é bug.
Casamento semântico por rota/breakpoint+texto/imagem/componente/
seção, não por id de caminho DOM. Os labs reais ainda divergem
(nós, theme contaminado, nomes genéricos) e o comparador reprova
apontando — equivalência zerada continua aberta. Checklist
completo da issue #4, item a item com evidência:
`docs/issue-4-checklist.md`. Matriz de compatibilidade gerada de
fixture com evidência (célula sem prova recente desce de nível):
`docs/COMPATIBILIDADE.md`.

## Provas desta rodada (labs, em cópias fora do repo)

- **Vanilla (`labs/html`)**, via CLI: pasta servida intacta +
  `export/<name>/` só com nomes em inglês: `briefingjs.fig`, `proof.txt`, `palette/`, `report.md`, `reference.json`,
  grafo e manifesto na mesma rodada — 4 telas, 2396 nós, 13
  componentes, 13 tokens, 6 assets. Comparador: geometria, texto,
  estilo, theme e contagens passam; reprova **77 achados de nome
  genérico de componente** (Li/Div/Svg/Campo... da detecção por
  repetição da base antiga) — o flagra conhecido da issue, agora
  com gate vermelho apontando o nó, em vez de carimbo.
- **TanStack+Nitro (`labs/tanstack`)**, via CLI: `bun run build`
  (Vite+Nitro) gerando `.output` intacto, servidor de produção
  `node .output/server/index.mjs`, captura e Figma em `export/<nome>/`
  na mesma rodada — 4 telas, 3177 nós, 18 componentes, 1670
  tokens, 6 assets. Comparador reprova nome genérico (64) e
  sanidade de theme (1670 tokens, maioria de biblioteca Tailwind
  sem declaração no CSS do projeto — contaminação detectada e
  explicada, não carimbada).
- **Plugin `briefingjs()` no `vite.config`** do lab tanstack
  (cópia): disparou no hook `compiled` do Nitro, capturou
  gabarito/grafo e isolou falha de emissão no manifesto com o
  build do site saindo **0** e o `.output` intacto — o
  comportamento seguro provado no motor real.
- `doctor`/`init`/`validate` exercitados: diagnóstico com exit
  code, descoberta de monorepo (`apps/*`), config inválida com
  todos os problemas listados.
- `tsc --noEmit` limpo sobre `src` (strict,
  `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).

## Limitações honestas

- **Figma real**: provado no lab html em 2026-12-26 (acima);
  reimportação de cada emissão segue manual/registrada.
- **Bin compilado provado**: pacote empacotado (`npm pack`),
  instalado global em prefixo limpo e executado pelo symlink do
  bin nos dois labs — vanilla (4 telas, 2396 nós) e
  TanStack+Nitro (`.output` intacto, 4 telas, 3177 nós) emitindo
  `.fig`/bundle/prova na mesma rodada do build normal. A causa
  do bloqueio anterior era a guarda de entrada da CLI comparar
  `argv[1]` sem resolver o symlink do bin instalado (saía 0 sem
  executar) somada a imports `.ts` no `src`; corrigido com
  `realpathSync` e specifiers `.js`, com regressão histórica em
  `tests/compiled-bin.test.mjs` (removido com a suíte antiga).
- Componente ainda é detecção por repetição de subárvore, com
  nome genérico frequente — identidade semântica da fonte é
  trabalho futuro (instrumentação no build). O comparador reprova
  isso de propósito.
- Token de biblioteca (Tailwind etc.) entra na captura; a
  classificação separa origem, mas o grafo ainda carrega todos —
  filtrar emissão por origem é decisão pendente.
- `themes`/`locales` na config são aceitos e declareds, mas a
  captura multi-tema/idioma ainda não roda: captura o padrão do
  site e registra a limitação.
- Rotas: config ou descoberta da base antiga; no lab tanstack só
  `/` foi descoberta (limitação registrada na rodada). Rotas do
  prerender do Nitro são lidas no plugin quando a config não
  declara as suas.
- Next/Nuxt/Astro/SvelteKit/Angular: runner genérico, sem plugin
  no motor provado. Segundo encaixe provado é pergunta aberta.
- Diff de screenshot é alimentado pelo par de determinismo da
  captura (rotulado, não é site × export) e por renders externos
  declareds; fidelidade site × export sem render declared segue
  limitação. Animações,
  traduções, Monaco/xterm/PDF renderizados e captura multi-tema/
  idioma/estado seguem sem prova — detalhe no checklist.
- Playwright é dependência do pacote, mas o Chromium é
  **instalação explícita** (`playwright install chromium`), sem
  postinstall mágico; `doctor` diagnostica e Chromium do sistema
  via CDP é caminho declared (`BRIEFING_CHROME`).

## Padrões seguros (perguntas abertas da issue §11)

Enquanto o Bruno não decide, vale o padrão seguro:

1. **Lentidão no build**: opt-in (CLI ou plugin explícito),
   orçamento é o da captura; nada roda sozinho em build alheio.
2. **Falha da emissão**: isolada e declared no manifesto, nunca
   sucesso vendido como prova Figma; derruba o build só com
   `failOnError` explícito. Na CLI, comparador reprovado sai 1.
3. **Ordem de stacks**: Nitro/Vite primeiro, vanilla junto;
   segundo encaixe provado em aberto.
4. **Plugin oficial x complementar**: complementar, via pontos
   oficiais de extensão (module/hooks), sem fork do motor.
5. **Instrumentação no código do usuário**: nenhuma nesta rodada;
   identidade é por rota+tamanho+caminho DOM.
6. **Config**: `briefingjs.json` na raiz + schema, descoberta com
   override manual (fechado no §13 da issue).
7. **Compatibilidade de schema**: `version: 1` em tudo; mudança
   incompatível sobe versão com migração ou recusa legível.
8. **Manter/remover/refazer**: nada apagado; base antiga rebaixada
   a peças reusadas (captura/codec/emissão) até o substituto
   provar equivalência.
9. **Chromium**: pacote com Playwright, navegador com instalação
   explícita e diagnóstico (`doctor`).

## Segurança como fronteira

O briefingjs executa código do projeto (build dele) — isso é o
desenho, declared. Ele não escreve dentro do artefato do motor
(só o manifesto adicional no mode plugin e a pasta de saída
Figma), não sobe dev server fingindo produção e não captura sem
navegador fingindo fidelidade. Varredura de segredo nos artifacts
gerados (incluindo binário `.fig` em `scanArtifacts`) e licença
de asset bloqueando redistribuição sem origem conhecida são da
metade B (`src/core/security.ts` + emissão); export não pode vazar
credencial do projeto nem redistribuir asset sem procedência.
O `emitAll` varre o conjunto completo emitido em quarentena
(`assertScannedPaths` confere varrido = emitido), com binário
decodificado: `.fig` via `readFig` (mensagem do canvas e entradas
do contêiner — imagem embutida em `images/<sha1>` decodificada
como PNG/JPG/GIF/WebP/AVIF/ICO/fonte/SVG pelo conteúdo, `meta.json`
como texto), `.aco` UTF-16BE, PDF Tj/TJ (array do TJ sem
kerning entre strings, kerning com sinal e comentário entre
operando e operador unem o texto mostrado) e streams decodificados
pelos filtros declarados (Flate/LZW/ASCII85/ASCIIHex/RunLength
e Crypt Identity como elo da cadeia, cadeia inclusa, chave só
vale no nível de cima do dicionário — isca aninhada ou em
string não conta, chave duplicada vale a última como o leitor
lê, valor composto sai balanceado e imagem inline
`BI`/`ID`/`EI` decodifica pelas abreviações `/F`/`/DP`/`/DL`
em content stream cru ou comprimido —,
`/Filter`/`DecodeParms`/`Length` indiretos
(`5 0 R`, inclusive objeto comprimido em `/ObjStm`, extraído
em segunda passada, e número indireto dentro do `DecodeParms`),
abreviação `/DP`, nome com escape
hexadecimal (`/Flate#44ecode`) e comentário entre tokens
normalizados, predictor TIFF/PNG
do `DecodeParms` desfeito;
DCTDecode como JPG embutido — conteúdo e XMP comprimidos
não escapam), metadado JPG, chunks de
texto PNG (`tEXt`/`zTXt`/`iTXt`/`eXIf`), extensões de texto GIF
(comentário partido em sub-blocos remontado), chunks `EXIF`/`XMP `
do WebP, itens Exif/XMP do AVIF/HEIC (tipo no `infe`, bytes onde
o `iloc` aponta), PNG embutido no ICO/CUR e tabela `name`
UTF-16BE de fonte TTF/OTF/TTC/WOFF/WOFF2 (tabelas comprimidas
em zlib/brotli e metadado estendido inclusos),
comprimidos inclusos) — segredo que só existe depois de
decodificar também bloqueia a promoção. O `merge` varre o `.fig`
unido do mesmo jeito antes de escrever; bloqueante não grava.
