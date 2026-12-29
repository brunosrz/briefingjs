# TanStack (Vectora)

Stack de teste do briefingjs: mesmo site de referência das outras
stacks, entregando as mesmas coisas com esta lista.

Motor desta bancada: Vite + Nitro — a bancada principal do encaixe do briefingjs, que como extensão do sistema de build emite Figma em vez de código aproveitando rotas, grafo, prerender e `.output` do motor.

- React 19
- TanStack Router
- TanStack Query
- TanStack Virtual
- Vite
- Nitro
- Tailwind v4
- @tailwindcss/typography
- tailwindcss-animate
- Radix completo
- cva
- clsx
- tailwind-merge
- next-themes
- Lucide
- @react-symbols/icons
- Motion
- Zustand
- Immer
- Zod
- date-fns
- Monaco
- xterm
- pdfjs
- react-markdown
- remark-gfm
- react-syntax-highlighter
- reagraph
- dnd-kit
- Paraglide
- Bun

## Estado

Site de referência refeito a partir do `labs/html`: mesmo conteúdo,
estrutura, paleta e textos PT/EN, com header/dropdown, toggle de
tema, hero com Motion, cards, trajetória e estado persistente
(Zustand + persist), gráfico Recharts, tabela ordenável, carrossel
Embla, formulário validado com Zod (Select/Checkbox Radix), dialog
Radix e playground em abas Radix (Monaco, xterm, grafo, markdown com
react-markdown, PDF com pdfjs e Cobrinha em canvas com as músicas
originais). i18n PT/EN com dicionário extraído do labs/html e
Paraglide no título/descrição.

Rodar: `bun install && bun run dev` (porta 3101) ou
`bun run build && bun run start`.

Os labs são o mesmo site: editor, terminal, grafo, PDF e jogo aqui
são porte fiel dos do `labs/html`, não versão resumida — diferença
entre labs é bug, não característica da stack.

> Export deste lab segue a ordem de 2026-12-28 (issue #4):
> componentes e variantes primeiro, paleta como variáveis/modes,
> idioma dentro da página, animações como troca de variante com
> Smart Animate e página única por último, com componentes e só 3 frames nela (mobile, tablet, pc).
> Tema, idioma e opção de componente não geram página. Checks em
> aberto; o modelo antigo de tela por combinação está aposentado.
