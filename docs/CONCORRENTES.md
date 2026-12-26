# Concorrentes

Regra: todo mundo que exporta código pra Figma, site pra Figma ou
Figma pra código é concorrente — extensão, plugin ou qualquer magia.
Anotar todos, estudar os relevantes.

Nitro, Turbo, Vite e os demais sistemas de build **não** entram
nesta lista: eles são o motor, e o makefig é a extensão que encaixa
neles. Concorrente é quem captura por fora; motor é onde a gente
pluga.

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

## Leitura

Cada concorrente ocupa uma pista só: captura de site, importação de
HTML, ou design → código — todos por fora do projeto, sem saber como
ele builda. Ninguém é extensão do sistema de build: plugar no motor
(Nitro, Turbo, Vite...), aproveitar o processo inteiro e emitir
Figma como artefato do build, com todos os componentes e telas,
componente + instância + Layout automático + variáveis. É aí que o
builder do makefig ataca, e é onde ninguém tá olhando. E sem ser só
React e Tailwind: somos os primeiros a não ser apenas isso.
