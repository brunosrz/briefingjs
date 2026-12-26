# TanStack (Vectora)

Stack de teste do briefing: mesmo site de referência das outras
stacks, entregando as mesmas coisas com esta lista.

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

Site de referência refeito a partir do `lab/html`: mesmo conteúdo,
estrutura, paleta e textos PT/EN, com header/dropdown, toggle de
tema, hero com Motion, cards, trajetória e estado persistente
(Zustand + persist), gráfico Recharts, tabela ordenável, carrossel
Embla, formulário validado com Zod (Select/Checkbox Radix), dialog
Radix e playground em abas Radix (Monaco, xterm, grafo, markdown com
react-markdown, PDF com pdfjs e Cobrinha em canvas com as músicas
originais). i18n PT/EN com dicionário extraído do lab/html e
Paraglide no título/descrição.

Rodar: `bun install && bun run dev` (porta 3101) ou
`bun run build && bun run start`.

Limitações desta rodada: exemplos do editor são recortes menores que
os do lab/html e só o TypeScript roda de verdade; terminal cobre os
comandos principais, não o interpretador inteiro; grafo mostra o
ecossistema de topo (sem a câmera física completa); PDF gera o
relatório em 3 páginas simples via pdfjs.
