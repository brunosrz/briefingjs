# src/frameworks — um TypeScript por framework

Fonte do inventário: `package.json` de cada lab +
`docs/STACKS-DE-TESTE.md` + `docs/COMPATIBILIDADE.md`.
Interface `detect`/`extract`/`emit` sobre evidência de projeto
(arquivos + deps + scripts + configs), tipos na união
discriminada em `src/vtypes/frameworks.ts`, registro central em
`index.ts` com prioridade declarada: meta-framework antes do
framework base (vinext antes de Next, Nuxt antes de Vue,
TanStack/Remix antes de React), HTML vanilla por último.
Emit produz o frame de estrutura (rotas + componentes como texto
selecionável).

| Framework      | Lab                         | Estado                               |
| -------------- | --------------------------- | ------------------------------------ |
| vinext         | vinext                      | placeholder (só README/package.json) |
| nextjs         | vinext (compatível)         | sem lab Next puro                    |
| tanstack-start | tanstack                    | implementado, deps reais             |
| remix          | remix                       | placeholder                          |
| nuxt           | vue-nuxt                    | deps reais, sem site                 |
| angular        | angular                     | placeholder                          |
| astro          | astro                       | placeholder                          |
| qwik           | qwik                        | placeholder                          |
| solid          | solid                       | placeholder                          |
| svelte         | svelte                      | placeholder                          |
| vue            | vue-nuxt, astro (ilha)      | deps reais via Nuxt                  |
| react          | tanstack/remix/vinext/astro | deps reais via TanStack              |
| lit            | html, tanstack              | implementado, deps reais             |
| html           | html                        | implementado, provado                |

Placeholder = handler por convenção de arquivos/deps da stack
planejada, sem prova de captura real até o lab ganhar site.
