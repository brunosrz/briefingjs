# src/libs — handlers específicos por lib

Um arquivo por lib, interface `detect`/`extract`/`emit`, tipos na
união discriminada em `src/vtypes/libs.ts`, registro central em
`index.ts` com prioridade declarada (menor primeiro). A captura
colapsa componentes de lib num nó com texto extraído e grava o
estado real em atributos `data-briefing-lib-*`; a emissão consulta
o registro antes do caminho genérico aproximado.

## Inventário labs html + tanstack

| Lib                                         | Onde                  | Handler       | Por quê                                    |
| ------------------------------------------- | --------------------- | ------------- | ------------------------------------------ |
| Monaco                                      | editor playground     | `monaco.ts`   | árvore virtualizada, estado é o modelo     |
| xterm.js                                    | terminal/saída        | `xterm.ts`    | buffer de linhas + cursor                  |
| Recharts / SVG manual                       | gráfico de repos      | `recharts.ts` | série label/valor some no colapso          |
| Grafo SVG próprio (grafo.json)              | playground grafo      | `graph.ts`    | nós/arestas/foco/zoom; não é reagraph      |
| pdfjs-dist                                  | playground PDF        | `pdf.ts`      | canvas sem text layer; página/zoom         |
| react-markdown + remark-gfm / prévia manual | playground markdown   | `markdown.ts` | blocos tipados com hierarquia              |
| Embla / trilho scroll-snap                  | carrossel de projetos | `carousel.ts` | slides + índice ativo                      |
| Canvas 2D (Cobrinha)                        | playground jogo       | `canvas.ts`   | bitmap + placar/fase como texto            |
| Radix (tabs, dropdown, …)                   | página/playground     | não           | DOM semântico comum, captura genérica fiel |
| Motion                                      | animações da página   | não           | metadados de animação já capturados        |
| TanStack Virtual                            | listas                | não           | itens renderizados são DOM comum           |
| Lit                                         | custom elements       | não           | shadow DOM aberto já atravessado           |
| mathjs                                      | terminal (cálculo)    | não           | sem superfície visual própria              |
| lucide-react                                | ícones                | não           | SVG inline já capturado                    |
