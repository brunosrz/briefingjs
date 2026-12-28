# src/frameworks — um TypeScript por framework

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
