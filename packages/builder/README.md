# briefing — builder

O builder é onde o briefing tem trabalho de verdade — e onde ninguém
tá olhando. Os concorrentes capturam uma tela ou colam um trecho de
código, por fora do projeto. O builder é outra coisa: **uma extensão
pros sistemas de build**. Nitro, Turbo, Vite e os demais motores são
o motor; o briefingjs é o escapamento stage 2/3 que encaixa neles,
aproveita os mesmos processos do build — descoberta de rotas, grafo
de módulos, presets, hooks, emissão de artefato e manifesto — e, em
vez de buildar código, builda Figma, analisando **todos os
componentes e telas do projeto**, não só o que aparece numa tela
específica. E sem ser só React e Tailwind: somos os primeiros a não
ser apenas isso.

Só código → Figma. O sentido inverso (Figma → código) é do plugin.

## Como o usuário usa

Hoje, do clone do briefing:

```bash
scons install          # builda e põe o binário briefing em ~/.local/bin
briefing build <pasta>  # de qualquer lugar
```

`scons uninstall` remove; `PREFIX=...` muda o destino. Clone
limpo não precisa de `bun install` manual: o SCons instala as
dependências sozinho antes de buildar, se faltarem ou estiverem
desatualizadas. O destino do
produto é instalar temporariamente no projeto, no espírito de
`turbo build` / `nitro build`:

```bash
bun add -d briefing
briefing build
```

De volta, algo pronto pra usar no Figma — um arquivo `.fig` gerado
direto como artefato do build, sem plugin, sem localhost manual e
sem colar código.

## O que ele faz

1. **Encaixa no sistema de build do projeto** — pluga nos pontos de
   extensão do motor (module/hooks no Nitro, plugin/environments no
   Vite, pipeline no Turbo...) e aproveita o processo: rotas que o
   motor já descobriu, grafo que ele já resolveu, CSS e assets já
   compilados. Nada de contornar o motor com um servidor solto.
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
- **Motores de build** (onde o briefingjs encaixa): Nitro, Vite, Turbo
  (Turborepo na orquestração, Turbopack no bundling), webpack,
  Rollup, Rolldown, esbuild, Parcel, Rspack; Nx e workspaces no
  monorepo; Node, Bun, Deno; npm, pnpm, yarn; Hono e Express no
  servidor; SSR, SSG e SPA.
- **Conteúdo rico**: editores (TipTap, Lexical), gráficos (Recharts,
  ECharts, D3), mapas, 3D, carrosséis; Storybook como fonte de
  componentes e tokens via Style Dictionary.

## Estado

Primeira entrega funcionando, em TypeScript, sem dependência de
runtime:

- CLI `briefing build [pasta]` com `--rotas`, `--tamanhos`, `--saida`,
  `--prova`, `--fig` e `--sem-navegador`. Cada build gera três
  arquivos em `dist/` na raiz de onde o comando roda, nomeados pelo
  projeto — buildando `labs/html` sai `dist/html.json`, `dist/html.txt`
  e `dist/html.fig` (`--saida` troca a pasta ou aponta o arquivo do bundle): bundle JSON, prova `.txt` em pseudocódigo (variáveis,
  componentes, instâncias, seções e árvore de nós — audita o build
  sem abrir o `.fig`) e o `.fig` direto do bundle.
- Detecção de projeto (vite/next/astro/html puro + gerenciador),
  dev server do próprio projeto numa porta livre (HTML puro ganha
  servidor estático próprio) e descoberta de rotas do roteamento.
- Captura por rota e tamanho: Playwright (Chromium) primeiro,
  Chromium/Chrome da máquina via CDP depois — computed styles e
  retângulos reais, página assentada (fontes + rolagem) antes de
  extrair. Sem navegador, fetch+parse com cascata CSS própria,
  resolução de `var()` e intérprete das classes utilitárias do
  Tailwind mais comuns; `--exigir-navegador` falha em vez de cair
  pra fetch (é o caminho da prova dos labs, `scons prova`).
- Paleta capturada exportada em `dist/<projeto>-cores/` nos
  formatos do mercado: `figma-colors.json`, `adobe-swatch.aco`,
  `sketch.sketchpalette`, `palette.svg`, `palette.pdf`,
  `palette.jpg` (rasterizado no Playwright) e README.
- Relatório de análise em `dist/<projeto>-relatorio.md`/`.pdf`:
  banner social, layout, tipografia, paleta por teoria das
  cores, cores, ícones, espaçamento, movimento, contraste WCAG,
  peso da página e infos de CSS — medido da captura.
- Bundle JSON estruturado: theme (variáveis claro/escuro, incluindo
  `@theme` do Tailwind v4, `data-tema`/`data-theme`, `.dark` e
  `@media prefers-color-scheme` — dark-first não inverte),
  componentes detectados por repetição de estrutura com variantes e
  instâncias marcadas, telas por rota × tamanho.
- Testes ponta a ponta com fixture HTML+CSS puro e fixture
  Vite+React+Tailwind.
- Reconhecimento de biblioteca no fonte: shadcn/ui (`components/ui/*`,
  com variantes e tamanhos do cva e usos com `variant`/`size`), Radix
  (`@radix-ui/react-*`) e Lucide (`lucide-react`); nós capturados
  anotados via `data-slot` e classes `lucide-*`.
- Codec kiwi + contêiner `.fig` (`src/kiwi.ts`, `src/fig.ts`):
  round-trip provado com schema sintético — ver
  [`../../docs/FIG.md`](../../docs/FIG.md).

- `.fig` gerado a partir do bundle (`src/fig-bundle.ts`): página,
  frames por tela, componentes, instâncias e variáveis, com
  round-trip de leitura provado em teste. Provado no lab HTML
  (`labs/html`): 4 telas, 8 componentes, theme 13/13.

Pendente, sem promessa — e o principal: **hoje o builder ainda roda
por fora do sistema de build**. Ele sobe o dev server do projeto e
captura; ainda não encaixa no motor (Nitro, Turbo, Vite...). O
encaixe de verdade — plugar nos hooks/environments/pipeline e emitir
Figma como artefato do build — é o norte definido, começando pelo
estudo de como o Nitro funciona por dentro. Também pendente: SPA sem
navegador captura só o shell (avisa em vez de fingir); o
`.fig` já segue o schema real conferido contra arquivo de verdade
([`../../docs/FIG.md`](../../docs/FIG.md)), mas abrir um gerado no
Figma real ainda é a prova final que falta. A saída de uso hoje é o
bundle JSON que o plugin importa, com a prova `.txt` pra auditar e o
`.fig` ao lado.
