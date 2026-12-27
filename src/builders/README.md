# src/builders — um TypeScript por builder/motor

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
