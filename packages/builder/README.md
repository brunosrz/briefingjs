# makefig — builder

O builder é onde o makefig tem trabalho de verdade — e onde ninguém
tá olhando. Os concorrentes capturam uma tela ou colam um trecho de
código; o builder **builda o app inteiro** e analisa **todos os
componentes e telas do projeto**, não só o que aparece numa tela
específica.

Só código → Figma. O sentido inverso (Figma → código) é do plugin.

## Como o usuário usa

Instala temporariamente no projeto e roda um comando de build, no
espírito de `turbo build` / `nitro build`:

```bash
bun add -d makefig
makefig build
```

De volta, algo pronto pra usar no Figma — se possível, um arquivo
`.fig` gerado direto, sem plugin, sem localhost manual e sem colar
código.

## O que ele faz

1. **Sobe o app do jeito que ele já sobe** — dev server do próprio
   projeto, sem integrar com cada build: se roda no navegador, a
   gente captura.
2. **Captura todas as rotas renderizadas** em vários tamanhos
   (mobile, tablet, laptop, widescreen).
3. **Lê o código-fonte** pra entender componentes: cada componente é
   criado **uma vez** no Figma e reusado como **instância** onde o
   código usa ele, com variantes — mudou o componente, muda em todo
   lugar, igual no React.
4. **Theme vira variáveis** (dark/light), layout vira **Layout
   automático bem feito**, nada de frame solto desenhado no olho.
5. **Reconhece a biblioteca**: um `Button` do shadcn/ui com variante
   `destructive`, um `Dialog` do Radix, um ícone do Lucide — viram o
   componente certo no Figma, não um retângulo genérico.

## Compatibilidade

Lista completa em [`../../docs/COMPATIBILIDADE.md`](../../docs/COMPATIBILIDADE.md).
Resumo do que precisa cobrir:

- **Frameworks**: React (Next, Vite, Remix, TanStack, Astro, vinext),
  Vue (Nuxt), Svelte/SvelteKit, Angular, Solid, Qwik, Lit e
  HTML + CSS puros.
- **Estilo**: Tailwind v3/v4, UnoCSS, CSS puro, SCSS, CSS Modules,
  styled-components, Emotion, vanilla-extract.
- **Componentes**: Radix, shadcn/ui, Base UI, React Aria, Headless
  UI, Ark UI, MUI, Chakra, Mantine, Ant Design, daisyUI; Vuetify e
  Quasar no Vue.
- **Animação**: Motion, GSAP, React Spring, Lottie, Rive — capturando
  o renderizado, animação vira estado final.
- **Ícones**: Lucide, Heroicons, Phosphor, Tabler, react-icons,
  Iconify — viram vetor.
- **Build/monorepo/runtime**: Vite, webpack, Rollup, Turbopack,
  Rspack; Turborepo, Nx, workspaces; Node, Bun, Deno; npm, pnpm,
  yarn; Nitro, Hono, Express; SSR, SSG e SPA.
- **Conteúdo rico**: editores (TipTap, Lexical), gráficos (Recharts,
  ECharts, D3), mapas, 3D, carrosséis; Storybook como fonte de
  componentes e tokens via Style Dictionary.

## Estado

A construir. O scanner que nasceu no Vectora
(`../figma/scan.mjs`) é o embrião: lê theme, componentes e telas e
monta o grafo de dependências. O builder generaliza isso pra
qualquer projeto da lista acima.
