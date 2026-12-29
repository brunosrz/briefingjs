# src/libs — handlers específicos por lib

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

Um arquivo por lib, interface `detect`/`extract`/`emit`, tipos na
união discriminada em `src/vtypes/libs.ts`, registro central em
`index.ts` com prioridade declarada (menor primeiro). A captura
colapsa componentes de lib num nó com texto extraído e grava o
estado real em atributos `data-briefingjs-lib-*`; a emissão consulta
o registro antes do caminho genérico aproximado.

## Inventário labs html + tanstack

| Lib                                         | Onde                  | Handler               | Por quê                                       |
| ------------------------------------------- | --------------------- | --------------------- | --------------------------------------------- |
| Monaco                                      | editor playground     | `monaco.ts`           | árvore virtualizada, estado é o modelo        |
| xterm.js                                    | terminal/saída        | `xterm.ts`            | buffer de linhas + cursor                     |
| Recharts / SVG manual                       | gráfico de repos      | `recharts.ts`         | série label/valor some no colapso             |
| Grafo SVG próprio (grafo.json)              | playground grafo      | `graph.ts`            | nós/arestas/foco/zoom; não é reagraph         |
| pdfjs-dist                                  | playground PDF        | `pdf.ts`              | canvas sem text layer; página/zoom            |
| react-markdown + remark-gfm / prévia manual | playground markdown   | `markdown.ts`         | blocos tipados com hierarquia                 |
| Embla / trilho scroll-snap                  | carrossel de projetos | `carousel.ts`         | slides + índice ativo                         |
| Canvas 2D (Cobrinha)                        | playground jogo       | `canvas.ts`           | bitmap + placar/fase como texto               |
| Radix (tabs, dropdown, …)                   | página/playground     | `radix.ts`            | diálogo/trigger com estado declarado          |
| Motion                                      | animações da página   | `motion.ts`           | metadados de animação capturados              |
| TanStack Virtual                            | listas                | `tanstack-virtual.ts` | placeholder: dep real, sem prova de captura   |
| Lit                                         | custom elements       | não                   | shadow DOM aberto já atravessado              |
| mathjs                                      | terminal (cálculo)    | `mathjs.ts`           | placeholder: dep real, sem superfície própria |
| lucide-react                                | ícones                | `lucide.ts`           | SVG inline vira VECTOR com geometria          |

## Inventário planejado completo

Fonte: `package.json` de cada lab + `docs/STACKS-DE-TESTE.md` +
`docs/COMPATIBILIDADE.md`. Cada lib abaixo tem seu `.ts` com
`detect`/`extract`/`emit`, inclusive não-visuais (estado,
validação, dados, i18n, datas): elas mudam o que o frame do
Figma mostra, então o estado entra tipado na união discriminada
em `src/vtypes/libs.ts`. Libs sem superfície própria detectam
pelo papel declarado na captura (`data-briefingjs-reconhecido`),
nunca por classe genérica que roubaria nó de outra lib.
Placeholder = stack planejada nos docs, lab ainda sem deps/site;
handler por convenção, sem prova de captura real.

| Lib                 | Onde                                           | Arquivo                  | Categoria | Estado                                       |
| ------------------- | ---------------------------------------------- | ------------------------ | --------- | -------------------------------------------- |
| shadcn-ui           | vinext                                         | `shadcn-ui.ts`           | component | placeholder/planned unless lab has real deps |
| base-ui             | astro (React island)                           | `base-ui.ts`             | component | placeholder/planned unless lab has real deps |
| react-aria          | transversal                                    | `react-aria.ts`          | component | placeholder/planned unless lab has real deps |
| headless-ui         | qwik (equivalent)/transversal                  | `headless-ui.ts`         | component | placeholder/planned unless lab has real deps |
| ark-ui              | solid                                          | `ark-ui.ts`              | component | placeholder/planned unless lab has real deps |
| mui                 | remix                                          | `mui.ts`                 | component | placeholder/planned unless lab has real deps |
| chakra              | transversal                                    | `chakra.ts`              | component | placeholder/planned unless lab has real deps |
| mantine             | transversal                                    | `mantine.ts`             | component | placeholder/planned unless lab has real deps |
| ant-design          | transversal                                    | `ant-design.ts`          | component | placeholder/planned unless lab has real deps |
| primereact          | transversal                                    | `primereact.ts`          | component | placeholder/planned unless lab has real deps |
| primeng             | angular                                        | `primeng.ts`             | component | placeholder/planned unless lab has real deps |
| daisyui             | transversal                                    | `daisyui.ts`             | component | placeholder/planned unless lab has real deps |
| flowbite            | transversal                                    | `flowbite.ts`            | component | placeholder/planned unless lab has real deps |
| quasar              | transversal (Vue)                              | `quasar.ts`              | component | placeholder/planned unless lab has real deps |
| bits-ui             | svelte                                         | `bits-ui.ts`             | component | placeholder/planned unless lab has real deps |
| qwik-ui             | qwik                                           | `qwik-ui.ts`             | component | placeholder/planned unless lab has real deps |
| heroicons           | remix/html                                     | `heroicons.ts`           | icon      | placeholder/planned unless lab has real deps |
| phosphor            | tanstack                                       | `phosphor.ts`            | icon      | placeholder/planned unless lab has real deps |
| tabler              | angular/html                                   | `tabler.ts`              | icon      | placeholder/planned unless lab has real deps |
| react-icons         | astro (React island)                           | `react-icons.ts`         | icon      | placeholder/planned unless lab has real deps |
| react-symbols       | tanstack                                       | `react-symbols.ts`       | icon      | placeholder/planned unless lab has real deps |
| lucide-solid        | solid                                          | `lucide-solid.ts`        | icon      | placeholder/planned unless lab has real deps |
| lucide-svelte       | svelte                                         | `lucide-svelte.ts`       | icon      | placeholder/planned unless lab has real deps |
| react-spring        | remix                                          | `react-spring.ts`        | animation | placeholder/planned unless lab has real deps |
| autoanimate         | tanstack/vue-nuxt                              | `autoanimate.ts`         | animation | placeholder/planned unless lab has real deps |
| lottie              | svelte                                         | `lottie.ts`              | animation | placeholder/planned unless lab has real deps |
| rive                | astro                                          | `rive.ts`                | animation | placeholder/planned unless lab has real deps |
| motion-one          | solid                                          | `motion-one.ts`          | animation | placeholder/planned unless lab has real deps |
| svelte-motion       | svelte                                         | `svelte-motion.ts`       | animation | placeholder/planned unless lab has real deps |
| tiptap              | vinext                                         | `tiptap.ts`              | editor    | placeholder/planned unless lab has real deps |
| lexical             | tanstack                                       | `lexical.ts`             | editor    | placeholder/planned unless lab has real deps |
| slate               | transversal                                    | `slate.ts`               | editor    | placeholder/planned unless lab has real deps |
| syntax-highlighter  | tanstack/remix                                 | `syntax-highlighter.ts`  | editor    | placeholder/planned unless lab has real deps |
| chartjs             | remix                                          | `chartjs.ts`             | chart     | placeholder/planned unless lab has real deps |
| d3                  | svelte                                         | `d3.ts`                  | chart     | placeholder/planned unless lab has real deps |
| maplibre            | remix                                          | `maplibre.ts`            | map       | placeholder/planned unless lab has real deps |
| leaflet             | angular                                        | `leaflet.ts`             | map       | placeholder/planned unless lab has real deps |
| three               | astro                                          | `three.ts`               | canvas3d  | placeholder/planned unless lab has real deps |
| react-three-fiber   | transversal                                    | `react-three-fiber.ts`   | canvas3d  | placeholder/planned unless lab has real deps |
| dnd-kit             | tanstack/vinext                                | `dnd-kit.ts`             | drag      | placeholder/planned unless lab has real deps |
| solid-dnd           | solid                                          | `solid-dnd.ts`           | drag      | placeholder/planned unless lab has real deps |
| svelte-dnd-action   | svelte                                         | `svelte-dnd-action.ts`   | drag      | placeholder/planned unless lab has real deps |
| cdk-drag-drop       | angular                                        | `cdk-drag-drop.ts`       | drag      | placeholder/planned unless lab has real deps |
| reagraph            | tanstack (planned; actual graph is custom SVG) | `reagraph.ts`            | chart     | placeholder/planned unless lab has real deps |
| markdown-it         | vue-nuxt                                       | `markdown-it.ts`         | editor    | placeholder/planned unless lab has real deps |
| ngx-markdown        | angular                                        | `ngx-markdown.ts`        | editor    | placeholder/planned unless lab has real deps |
| solid-markdown      | solid                                          | `solid-markdown.ts`      | editor    | placeholder/planned unless lab has real deps |
| svelte-markdown     | svelte                                         | `svelte-markdown.ts`     | editor    | placeholder/planned unless lab has real deps |
| ng2-pdf-viewer      | angular                                        | `ng2-pdf-viewer.ts`      | editor    | placeholder/planned unless lab has real deps |
| ngx-monaco-editor   | angular                                        | `ngx-monaco-editor.ts`   | editor    | placeholder/planned unless lab has real deps |
| unocss              | astro                                          | `unocss.ts`              | style     | placeholder/planned unless lab has real deps |
| emotion             | remix (MUI)                                    | `emotion.ts`             | style     | placeholder/planned unless lab has real deps |
| styled-components   | transversal                                    | `styled-components.ts`   | style     | placeholder/planned unless lab has real deps |
| vanilla-extract     | solid                                          | `vanilla-extract.ts`     | style     | placeholder/planned unless lab has real deps |
| scss                | vue-nuxt/angular                               | `scss.ts`                | style     | placeholder/planned unless lab has real deps |
| less                | html                                           | `less.ts`                | style     | placeholder/planned unless lab has real deps |
| css-modules         | remix                                          | `css-modules.ts`         | style     | placeholder/planned unless lab has real deps |
| tailwind-typography | tanstack                                       | `tailwind-typography.ts` | style     | placeholder/planned unless lab has real deps |
| tailwindcss-animate | tanstack                                       | `tailwindcss-animate.ts` | animation | placeholder/planned unless lab has real deps |
| zustand             | tanstack/vinext                                | `zustand.ts`             | store     | placeholder/planned unless lab has real deps |
| pinia               | vue-nuxt                                       | `pinia.ts`               | store     | placeholder/planned unless lab has real deps |
| redux               | remix                                          | `redux.ts`               | store     | placeholder/planned unless lab has real deps |
| jotai               | transversal                                    | `jotai.ts`               | store     | placeholder/planned unless lab has real deps |
| ngrx                | angular                                        | `ngrx.ts`                | store     | placeholder/planned unless lab has real deps |
| rxjs                | angular                                        | `rxjs.ts`                | store     | placeholder/planned unless lab has real deps |
| tanstack-query      | tanstack/vinext                                | `tanstack-query.ts`      | data      | placeholder/planned unless lab has real deps |
| tanstack-table      | tanstack                                       | `tanstack-table.ts`      | data      | placeholder/planned unless lab has real deps |
| tanstack-form       | tanstack                                       | `tanstack-form.ts`       | form      | placeholder/planned unless lab has real deps |
| tanstack-virtual    | tanstack                                       | `tanstack-virtual.ts`    | data      | placeholder/planned unless lab has real deps |
| tanstack-router     | tanstack                                       | `tanstack-router.ts`     | data      | placeholder/planned unless lab has real deps |
| react-hook-form     | vinext                                         | `react-hook-form.ts`     | form      | placeholder/planned unless lab has real deps |
| formik              | remix                                          | `formik.ts`              | form      | placeholder/planned unless lab has real deps |
| zod                 | all stacks                                     | `zod.ts`                 | form      | placeholder/planned unless lab has real deps |
| immer               | tanstack/vinext                                | `immer.ts`               | store     | placeholder/planned unless lab has real deps |
| clsx                | tanstack                                       | `clsx.ts`                | style     | placeholder/planned unless lab has real deps |
| cva                 | tanstack                                       | `cva.ts`                 | style     | placeholder/planned unless lab has real deps |
| tailwind-merge      | tanstack                                       | `tailwind-merge.ts`      | style     | placeholder/planned unless lab has real deps |
| next-themes         | tanstack/vinext                                | `next-themes.ts`         | style     | placeholder/planned unless lab has real deps |
| paraglide           | tanstack                                       | `paraglide.ts`           | i18n      | placeholder/planned unless lab has real deps |
| date-fns            | all stacks                                     | `date-fns.ts`            | util      | placeholder/planned unless lab has real deps |
| mathjs              | html/tanstack                                  | `mathjs.ts`              | util      | placeholder/planned unless lab has real deps |
| tree-sitter         | html/tanstack                                  | `tree-sitter.ts`         | util      | placeholder/planned unless lab has real deps |
| gdscript            | html/tanstack                                  | `gdscript.ts`            | util      | placeholder/planned unless lab has real deps |
| storybook           | vinext (stack 1)                               | `storybook.ts`           | design    | placeholder/planned unless lab has real deps |
| style-dictionary    | vinext (stack 1)                               | `style-dictionary.ts`    | design    | placeholder/planned unless lab has real deps |
