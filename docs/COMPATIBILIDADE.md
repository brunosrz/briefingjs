# Compatibilidade — o que o briefing precisa suportar

O package tem o trabalho de verdade: basicamente buildar o app do
usuário e analisar todos os componentes e telas. Esta é a lista do
que precisamos ser compatíveis.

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

## Build / bundler

- Vite, webpack, Rollup, esbuild, Parcel, Turbopack, Rspack
- Builds próprios: Next, Nuxt, Astro, SvelteKit, vinext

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

Em vez de integrar com cada build, o package sobe o app do jeito que
ele já sobe (dev server do próprio projeto), captura as rotas
renderizadas e lê o código-fonte pros componentes: "se roda no
navegador, a gente captura". Capturando o renderizado, animação vira
estado final, ícone vira vetor, gráfico vira imagem ou vetor — a
biblioteca some e sobra o visual. O ponto difícil é reconhecer o
componente (ex.: `Button` do shadcn, variante `destructive`) pra
virar instância certa no Figma, em vez de frame solto.
