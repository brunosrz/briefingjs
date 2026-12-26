# Compatibilidade — o que o briefing precisa suportar

O briefingjs é uma extensão pros sistemas de build: encaixa no motor
que o app já usa (Nitro, Turbo, Vite e demais) e, aproveitando os
mesmos processos desse build, emite Figma em vez de código. O
package tem o trabalho de verdade — analisar todos os componentes e
telas a partir do processo de build real. Esta é a lista do que
precisamos ser compatíveis, começando pelos motores.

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
Capturando o renderizado, animação vira estado final, ícone vira
vetor, gráfico vira imagem ou vetor — a biblioteca some e sobra o
visual. O ponto difícil é reconhecer o componente (ex.: `Button` do
shadcn, variante `destructive`) pra virar instância certa no Figma,
em vez de frame solto.

Estado honesto: hoje o builder ainda captura por fora (dev server do
projeto + navegador/fetch). O encaixe nos motores é o norte — o
estudo do Nitro é o primeiro passo dele.
