# src/builders — um TypeScript por builder/motor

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

Fonte do inventário: `package.json` de cada lab +
`docs/STACKS-DE-TESTE.md` + `docs/COMPATIBILIDADE.md`.
Interface `detect`/`extract`/`emit` sobre evidência de projeto;
emit produz o `BuilderPlan` (passos, artefato, limitações
nomeadas). Runners existentes reaproveitados, não substituídos:
`nitro.ts`/`vite.ts`/`next.ts` mantêm `buildProduction` e
ganharam handler de registro. Tipos em `src/vtypes/builders.ts`,
registro em `index.ts`: motor específico antes do Vite genérico
que ele usa por baixo, orquestradores por último.

| Builder                                          | Lab                               | Estado                              |
| ------------------------------------------------ | --------------------------------- | ----------------------------------- |
| nitro                                            | tanstack (+ Nuxt/Solid por baixo) | provado                             |
| vite                                             | tanstack e stacks Vite            | declared                            |
| next                                             | vinext (compatível)               | declared, sem plugin no next.config |
| html                                             | html                              | provado, sem build                  |
| nuxt                                             | vue-nuxt                          | não provado, lab sem site           |
| astro                                            | astro                             | não provado, placeholder            |
| sveltekit                                        | svelte                            | não provado, placeholder            |
| angular                                          | angular                           | não provado, placeholder            |
| remix                                            | remix                             | não provado, placeholder            |
| solid                                            | solid                             | não provado, placeholder            |
| qwik                                             | qwik                              | não provado, placeholder            |
| vinext                                           | vinext                            | não provado, placeholder            |
| webpack / rspack                                 | remix (planejado)                 | transversal                         |
| nx                                               | angular (planejado)               | orquestrador                        |
| turborepo                                        | vinext (planejado)                | orquestrador                        |
| scons                                            | briefingjs                        | provado (build próprio)             |
| hono / express / fastify                         | servidor transversal              | planejado                           |
| deno / cloudflare-workers                        | runtime transversal               | planejado                           |
| lerna                                            | monorepo transversal              | planejado                           |
| esbuild / parcel / rollup / turbopack / rolldown | bundlers transversais             | planejado/indireto                  |

`proven: false` no estado extraído = detectado por convenção,
encaixe não provado; limitação nomeada, nunca promessa.
