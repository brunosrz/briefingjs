# Stacks de teste — mesmo site, todos os frameworks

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

Ideia doente (do jeito bom): uma pasta com vários projetos, todos
iguais — scaffolds de 1 página com os mesmos componentes — pra botar
em prática o suporte do builder. Como o briefingjs é uma extensão pros
sistemas de build, cada stack exercita um **motor** diferente
(Nitro, Vite, Turborepo, webpack/Rspack, Nx...): o mesmo site
buildado por cada motor, com o briefingjs encaixando em cada processo e
emitindo Figma em vez de código. Um projeto por framework (cobre a
família dele); dependências podem e devem repetir entre stacks,
framework não. Cada stack roda o bootstrap/init oficial, instala o
que falta e implementa o mesmo site de referência.

Regra de distribuição: tudo da lista de compatibilidade
([COMPATIBILIDADE.md](COMPATIBILIDADE.md)) precisa aparecer em pelo
menos uma stack, e o que é transversal (ícones, animação, estado,
gráfico, carrossel) aparece em várias — cada stack com um pacote
diferente da mesma categoria, pra cobrir a categoria inteira.

## Stack TanStack (padrão ouro, a do Bruno, baseada no Vectora)

É o método real dele, tirado dos package.json dos repos dele
(Vectora, brunosrz.com, bau-de-berries, cantos-da-canastra). Só entra
o que afeta o builder — o que vira componente, nó ou estilo no Figma.
Ferramenta (oxlint, knip, prettier), teste (Vitest, Playwright) e
distribuição (Electron, PWA) ficam fora.

- React 19, TanStack Router + Query + Virtual, Vite, Nitro
- Tailwind v4 (+ typography + animate)
- Radix completo, cva + clsx + tailwind-merge, next-themes
- Lucide e @react-symbols/icons
- Motion
- Zustand, Immer, Zod, date-fns
- Monaco, xterm, pdfjs, react-markdown, syntax-highlighter, reagraph,
  dnd-kit
- Paraglide (i18n)

**As demais stacks miram nisso**: entregar as mesmas coisas do site
de referência com alternativas, sempre com variedade pra explorar o
máximo de biblioteca possível. Cada categoria (componentes, ícones,
animação, estado, gráfico, editor...) troca de pacote a cada stack.

## Stacks

### 1. vinext + Vite + Turborepo + shadcn/ui

Motor: Vite + Turborepo (orquestração) — o briefingjs encaixa no pipeline do Turbo e nos plugins do Vite.

O vinext é a mesma coisa do Next (API do Next reimplementada sobre
Vite, da Cloudflare) — ocupa o lugar do Next e exercita o mesmo
caminho.

- Bootstrap: `create-vinext-app` em monorepo Turborepo (pnpm
  workspaces)
- Estilo: Tailwind v4 (CSS-first)
- Componentes: shadcn/ui (Radix por baixo), Lucide
- Animação: Motion
- Estado/dados: Zustand, TanStack Query, React Hook Form
- Conteúdo: Recharts, Embla, TipTap
- Cobre: vinext, Vite, Turborepo, pnpm, shadcn/ui, Radix, Lucide,
  Motion, Zustand, família Next/React SSR, deploy Workers

### 2. TanStack + Vite + Nitro + Radix

Motor: Vite + Nitro — environments do Vite pra página/CSS, Nitro pra rotas, prerender e `.output`. É a bancada principal do encaixe.

- Bootstrap: TanStack Start/Router com Vite e plugin Nitro (bun
  workspaces)
- Estilo: Tailwind v4
- Componentes: Radix direto (sem shadcn), Phosphor
- Animação: Motion (de novo — transversal), AutoAnimate
- Estado/dados: Zustand (de novo), TanStack Table/Form
- Conteúdo: ECharts, Swiper, Lexical
- Servidor: Nitro, Hono numa rota de API
- Cobre: TanStack, Nitro, Hono, Radix puro, Phosphor, bun

### 3. Remix + webpack/Rspack + MUI

Motor: webpack/Rspack — o encaixe aqui é via plugin do bundler.

- Bootstrap: `create-remix`
- Estilo: Emotion (MUI), CSS Modules
- Componentes: MUI, Heroicons
- Animação: React Spring
- Estado/dados: Redux, Formik
- Conteúdo: Chart.js, MapLibre
- Cobre: Remix, webpack/Rspack, MUI, Emotion, Heroicons, Redux

### 4. Vue + Nuxt

Motor: Nuxt/Nitro por baixo — mesmo motor do lab TanStack, outro framework por cima.

- Bootstrap: `nuxi init` (yarn workspaces)
- Estilo: Tailwind v4, SCSS
- Componentes: Vuetify, PrimeVue, Iconify
- Animação: GSAP, AutoAnimate
- Estado/dados: Pinia
- Conteúdo: ECharts (vue-echarts), Swiper
- Cobre: Vue, Nuxt, Vuetify, PrimeVue, Iconify, GSAP, Pinia, yarn

### 5. Svelte + SvelteKit

Motor: Vite (SvelteKit) — plugin do Vite com o compilador do Svelte no grafo.

- Bootstrap: `sv create`
- Estilo: Tailwind v4
- Componentes: bits-ui (Radix do Svelte), Lucide Svelte
- Animação: Motion (svelte-motion) / transições nativas, Lottie
- Estado: stores nativas
- Conteúdo: D3
- Cobre: Svelte, SvelteKit, bits-ui, Lucide de novo, Lottie, D3

### 6. Angular

Motor: Nx + builder do Angular — orquestração e build próprios pra encaixar.

- Bootstrap: `ng new` (Nx por cima)
- Estilo: SCSS, Tailwind v3 (config JS)
- Componentes: PrimeNG, Tabler Icons
- Animação: animações nativas do Angular
- Estado/dados: RxJS, NgRx
- Conteúdo: ECharts (ngx-echarts), Leaflet
- Cobre: Angular, Nx, PrimeNG, Tabler, Tailwind v3, RxJS

### 7. Astro + ilhas

Motor: Vite (Astro) — ilhas de três frameworks no mesmo grafo.

- Bootstrap: `create astro`
- Estilo: UnoCSS
- Ilhas: React (Base UI + react-icons), Vue, Svelte na mesma página
- Animação: GSAP
- Conteúdo: Rive, Three.js
- Cobre: Astro, UnoCSS, Base UI, react-icons, Rive, Three.js, SSG

### 8. Solid + SolidStart

Motor: Vite (SolidStart, com Nitro no servidor).

- Bootstrap: `create-solid`
- Estilo: vanilla-extract
- Componentes: Ark UI (Solid), Lucide Solid
- Animação: Motion One
- Cobre: Solid, Ark UI, vanilla-extract, Lucide de novo

### 9. Qwik + Qwik City

Motor: Vite (Qwik City) — resumability muda o que o build emite.

- Bootstrap: `create qwik`
- Estilo: CSS puro com variáveis
- Componentes: Headless UI equivalente / qwik-ui
- Cobre: Qwik, resumability

### 10. HTML + CSS puros

Motor: nenhum — é o chão da compatibilidade, sem sistema de build pra encaixar; o briefingjs captura o estático direto.

- Sem bootstrap: arquivos na mão, servidor estático
- Estilo: CSS puro, Less num arquivo, styled-components não (sem
  framework) — JS vanilla com web components (Lit num componente)
- Ícones: SVG inline (Tabler/Heroicons como arquivo)
- Cobre: o chão da compatibilidade, Lit/web components

### Transversais ainda sem stack fixa

- Chakra, Mantine, Ant Design, daisyUI, Flowbite, React Aria:
  segunda leva de stacks React ou troca de biblioteca numa stack
  existente
- Storybook + Style Dictionary: entram na stack 1 como fonte de
  componentes/tokens
- Deno, Express, Fastify, Lerna, esbuild/Parcel/Rollup/Turbopack:
  cobertos indiretamente (build interno das stacks) ou em stack de
  servidor dedicada se precisar

## O site de referência (mesmo em todas)

Precisa exercitar tudo que prometemos suportar, numa página só:

- **Header** com logo, navegação e botões em variantes (primário,
  secundário, destructive, ghost; tamanhos)
- **Hero** com título, texto, CTAs e imagem — **animação de entrada**
  e hover animado (Motion/GSAP/spring, conforme a stack)
- **Cards** repetidos (componente + instâncias) com badge, ícone e
  preço
- **Dados/estado**: contador/carrinho (Zustand/Pinia/RxJS/stores)
  mudando a UI
- **Formulário** com validação, input, select, checkbox, textarea
- **Dialog/modal**, **tabs**, **dropdown**
- **Gráfico** e **carrossel**
- **Tabela** de dados
- **Editor rico** ou área de texto formatado onde a stack tiver
- **Theme claro/escuro** com variáveis CSS (tokens)
- **Footer** com links e ícones sociais

Regra: mesmo conteúdo, mesmos texts, mesma estrutura visual em
todas as stacks — o que muda é só como cada framework escreve isso.
Assim o bundle que o builder gerar tem que sair equivalente em
todas, e qualquer diferença é bug nosso, não do site.
