# Concorrentes

> **Registro histórico.** O conteúdo abaixo descreve uma investigação ou referência anterior. A base do PR #57 removeu a implementação versionada de `src/` e `tests/`. Caminhos, alegações de capacidade e provas citados neste documento não comprovam o estado atual. O desenho vigente está em [arquitetura](arquitetura.md) e os critérios de prova em [gates](gates.md).

## Site/código → Figma

- **Export to Figma** — extensão Chrome, referência da categoria.
  https://www.exporttofigma.com/ (comparações em /vs)
- **html.to.design** — plugin Figma, importa URL/HTML colado.
- **Fronty** — imagem/site → código e Figma.
- **Magicul** — design → código com IA.
- **Relume** — site builder com exportação pro Figma.
- **Webcrumbs** — componentes e importação pro Figma.
- **React Tailwind to Design** — plugin da comunidade, cola JSX.
  https://www.figma.com/community/plugin/1575980360466192568/react-tailwind-to-design
- **Code-to-Figma** — plugin da comunidade, captura localhost.
  https://www.figma.com/community/plugin/1629968321637489252/code-to-figma-react-next-vite-on-figma
- Plugins "HTML to Figma" gratuitos da comunidade do Figma (categoria).

## Figma → código

- **Anima** — plugin, Figma → React/HTML, o mais maduro da pista.
- **Locofy** — plugin, Figma → React/Vue/Angular/Flutter/RN; tem
  extensão VS Code e MCP.
- **Builder.io Visual Copilot** — plugin, Figma → código no repo e
  design system do usuário.
- **Kombai** — Figma → código com IA.
- **CopyCat** — Figma → código.
- **Figma MCP oficial** — servidor MCP do próprio Figma pra agentes
  de código (Claude Code, Cursor, Codex).
- **Zeplin** — specs e snippets (não constrói a página).

## Adjacentes (geram design/código por IA)

- Galileo AI, Magician, UX Pilot, Codia AI Remixr, Uizard
- v0, Bolt, Lovable (geradores de site por prompt)

## Análise de produto (design system a partir do site)

- **Extensão de análise mostrada pelo Bruno em 26/12/2026**
  (nome não identificado nos prints — o "Restam 7" que aparece
  no painel é o contador de usos gratuitos restantes, não o
  nome do produto) — concorrente de peso na análise: a "Visão
  geral" dela é uma análise real do produto, não só captura.
  Entrega
  banner social capturado, layout, tipografia (famílias com
  pesos/estilos), paleta por teoria das cores
  (primária/secundária/terciária/neutra com escalas), cores,
  ícones (detecta a biblioteca, ex.: Lucide, com tamanho/traço),
  espaçamento (base e escala), movimento (durações, easings,
  hover, prefers-reduced-motion), contraste WCAG (OK/falha),
  peso da página e infos de CSS. É a régua do nosso relatório
  de análise (`export/<nome>/report.md`/`.pdf` na raiz, gerado
  pelo builder a partir da mesma captura do .fig). Além da visão
  geral, a extensão tem: **DESIGN.md e SKILL.md gerados** —
  mesmo conteúdo nos dois (o SKILL.md com frontmatter
  `name`/`description` de skill de agente), em inglês, com
  Mission, Brand (produto/URL/audiência/superfície), Style
  Foundations em tokens `chave=valor` (layout, tipografia,
  papéis de cor, paleta, escala de espaçamento com base,
  raio/sombra/motion, ícones), Layout System, Accessibility
  (WCAG 2.2 AA com contraste medido na página), Writing Tone
  e Rules Do/Don't — pronto pra colar em Claude Code/Cursor/
  Codex; **galeria de assets** (todos os SVGs e imagens da
  página com formato, dimensões e download); **inspetor de
  fontes** (famílias com pesos/estilos e hover em qualquer
  texto mostrando fonte, tamanho, peso, entrelinha e cor); e
  **inspetor de elemento** (hover destaca o elemento com tag/
  classe, dimensões e padding/margem medidos na tela).
- **Export to Figma** também exporta a paleta capturada num zip
  (figma-colors.json, adobe-swatch.aco, sketch.sketchpalette,
  palette.svg/pdf/jpg) — o builder gera os mesmos formatos em
  `export/<nome>/palette/` na raiz.

## Leitura

Cada concorrente ocupa uma pista só: captura de site, importação de
HTML, ou design → código — todos por fora do projeto, sem saber como
ele builda. Ninguém é extensão do sistema de build: plugar no motor
(Nitro, Turbo, Vite...), aproveitar o processo inteiro e emitir
Figma como artefato do build, com componentes e variantes primeiro,
instâncias nos 3 frames (mobile, tablet, pc) da página única, auto-layout,
variáveis/modes e animações do código como troca de variante —
concorrente que captura DOM por fora entrega página congelada. É aí que o
builder do briefingjs ataca, e é onde ninguém tá olhando. E sem ser só
React e Tailwind: somos os primeiros a não ser apenas isso.
