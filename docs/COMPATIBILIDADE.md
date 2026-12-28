# Compatibilidade — matriz com evidência e alvo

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

**Figma real provado no lab html em 2026-12-26** ([https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html](https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html));
cada emissão nova não é reimportada automaticamente.
Compatibilidade aqui não
é lista de desejo: a matriz abaixo é gerada de fixtures declareds
por `generateCompatibilityMatrix` (`src/core/contracts.ts`), com
evidência e data por célula. Célula sem prova recente desce de
nível sozinha (janela declared de 90 dias): "provado" sem
evidência vira "não provado", com evidência velha ou sem data vira
"declared", sempre com o motivo. O resto deste documento é o
**alvo** de compatibilidade — o que precisamos suportar —, não
suporte entregue. Checklist da issue #4:
`docs/issue-4-checklist.md`.

Matriz gerada em 2026-12-26 por `generateCompatibilityMatrix` (janela de evidência: 90 dias; célula sem prova recente desce de nível sozinha).

| Motor     | Stack                                                     | Nível                        | Evidência                                                                                              | Limitações                                                                                                                         |
| --------- | --------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| html      | HTML/CSS/JS vanilla (labs/html)                           | provado                      | lab-build: labs/html via CLI e bin compilado instalado (PR #8, commit 7530b9e) (2026-12-26)            | comparador reprova nomes genéricos de componente (77 achados na prova do PR #8)                                                    |
| nitro     | Vite+TanStack+Nitro (labs/tanstack)                       | provado                      | lab-build: labs/tanstack via CLI, plugin compiled e bin compilado (PR #8, commit 7530b9e) (2026-12-26) | comparador reprova nomes genéricos (64) e theme contaminado (1670 tokens) na prova do PR #8; rotas além de / só via config/--rotas |
| next      | Next (labs/vinext é o alvo, ainda só README/package.json) | declared (sem prova recente) | código: src/builders/next.ts (runner genérico) (2026-12-26)                                            | sem encaixe no motor provado                                                                                                       |
| vite      | Vite puro (sem Nitro)                                     | declared (sem prova recente) | código: src/builders/vite.ts + plugin buildApp em src/builders/nitro.ts (2026-12-26)                   | sem lab Vite puro provado nesta rodada                                                                                             |
| angular   | Angular (labs/angular sem site)                           | não provado                  | (nenhuma)                                                                                              | runner genérico apenas; lab sem site                                                                                               |
| astro     | Astro (labs/astro sem site)                               | não provado                  | (nenhuma)                                                                                              | runner genérico apenas; lab sem site                                                                                               |
| nuxt      | Vue+Nuxt (labs/vue-nuxt sem site)                         | não provado                  | (nenhuma)                                                                                              | runner genérico apenas; lab sem site                                                                                               |
| sveltekit | SvelteKit (labs/svelte sem site)                          | não provado                  | (nenhuma)                                                                                              | runner genérico apenas; lab sem site                                                                                               |

Equivalência entre as stacks provadas (html×tanstack, mesmo site)
ainda reprova no comparador semântico pelas divergências acima —
provado que builda junto não é bundle equivalente zerado.

## Alvo de compatibilidade

## Frameworks / UI

- React: Next, Vite, Remix, TanStack, Astro (ilhas), vinext
  (Next sobre Vite, da Cloudflare)
- Vue: Nuxt, Vite
- Svelte/SvelteKit, Angular, Solid, Qwik, Lit/web components
- HTML + CSS puros, sem framework

## Estilo

- Tailwind v3 e v4 (config JS e CSS-first), UnoCSS
- CSS puro, SCSS/Sass, Less, CSS Modules
- styled-components, Emotion, vanilla-extract

## Motores de build (onde o briefingjs encaixa)

- Nitro — motor de servidor/SSR; o primeiro a estudar por dentro
  (descoberta de rotas, presets, hooks, `.output` + manifesto)
- Vite — environments client/ssr, plugins e `buildApp`; é onde
  página, CSS e componente moram nas stacks Vite
- Turborepo (orquestração de monorepo) e Turbopack (bundler)
- webpack, Rollup, esbuild, Parcel, Rspack, Rolldown
- Builds próprios: Next, Nuxt, Astro, SvelteKit, vinext

Motor não é concorrente nem referência: é o motor. O briefingjs é o
escapamento que encaixa nele — um adaptador por motor, reaproveitando
descoberta de rotas, grafo de módulos, presets/hooks e emissão de
artefato que o motor já faz.

## Monorepo / orquestração

- Turborepo, Nx, Lerna
- pnpm workspaces, bun workspaces, yarn workspaces

## Runtime / gerenciador

- Node, Bun, Deno
- npm, pnpm, yarn, bun install
- Cloudflare Workers como destino de deploy

## Servidor / SSR

- Nitro, Hono, Express, Fastify
- SSR, SSG e SPA pura

## Bibliotecas de componentes

- Radix, shadcn/ui, Base UI, React Aria, Headless UI, Ark UI
- MUI, Chakra, Mantine, Ant Design, PrimeReact, daisyUI, Flowbite
- Vuetify, Quasar, PrimeVue (Vue)

## Animação / movimento

- Motion (Framer Motion), GSAP, React Spring, AutoAnimate
- Lottie, Rive

## Ícones

- Lucide, Heroicons, Phosphor, Tabler, react-icons, Iconify

## Formulários / dados / estado

- React Hook Form, Formik
- TanStack Query/Table/Form
- Zustand, Redux, Jotai

## Conteúdo rico

- Editores: TipTap, Lexical, Slate
- Gráficos: Recharts, ECharts, Chart.js, D3
- Mapas: MapLibre, Leaflet
- 3D: Three.js, React Three Fiber
- Carrossel: Swiper, Embla

## Design systems

- Storybook como fonte de componentes
- Tokens via Style Dictionary

## Estratégia

Integrar com cada build, não contornar o build. O briefingjs pluga nos
pontos de extensão que o motor oferece (module/hooks no Nitro,
plugin/environments no Vite, pipeline no Turbo...) e aproveita o
processo: rotas que o motor já descobriu, grafo que ele já resolveu,
CSS e assets já compilados, artefato e manifesto já emitidos. Sobre
esse resultado de verdade — não sobre dev server solto — captura as
rotas renderizadas e lê o código-fonte pros componentes: "se roda no
navegador, a gente captura", mas o que roda é o produto buildado.
Capturando só o renderizado, animação viraria estado final — por isso
lemos o código de animação e emitimos troca de variante animada;
ícone vira
vetor, gráfico vira imagem ou vetor — a biblioteca some e sobra o
visual. O ponto difícil é reconhecer o componente (ex.: `Button` do
shadcn, variante `destructive`) pra virar instância certa no Figma,
em vez de frame solto.

Estado honesto: o encaixe provado hoje é vanilla e
Vite+TanStack+Nitro, com build real e artefato de produção servido
pra captura (matriz acima). Os demais motores são detectados e
rodam pelo runner genérico, sem encaixe próprio provado — e a
lista acima continua sendo alvo, não entrega. **Figma real: não
provado nesta rodada.**
