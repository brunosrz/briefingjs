# briefing — navegador

Extensão pra navegadores **Chromium e Firefox** que captura a página
aberta e manda pro Figma como camadas editáveis. É a peça de entrada
mais simples do briefing: o usuário já tá olhando pra página, clica, e
ela aparece no Figma — sem screenshot, sem redesenhar.

A referência da categoria é o
[Export to Figma](https://www.exporttofigma.com/); os concorrentes
dessa pista estão em
[`../../docs/CONCORRENTES.md`](../../docs/CONCORRENTES.md).

Esta é a única peça **sem motor de build**: o briefingjs é, no conceito,
uma extensão pros sistemas de build (Nitro, Turbo, Vite...) que em
vez de buildar código builda Figma — mas página aberta atrás de
login não tem build pra encaixar. Aqui a captura é da tela viva,
mesmo; quem encaixa no motor é o [builder](../builder/README.md).

## Papel

**Só página → Figma.** Sem importar do Figma pro código — esse
sentido é do [plugin](../figma/README.md). E sem analisar projeto:
quem entende todos os componentes e telas encaixando no sistema de
build é o [builder](../builder/README.md). A extensão captura **o que tá na
tela**, do jeito que o usuário tá vendo:

- Página atrás de login, estado atual da SPA, modal aberto, aba
  selecionada — o que o builder e a importação por URL não enxergam,
  porque eles capturam a página "fria".
- Site de terceiro pra redesenhar, referência pra estudar, tela de
  produção pra documentar.

## Como o usuário usa

Instala a extensão (Chrome Web Store / Firefox Add-ons, ou carregada
local em modo desenvolvedor), abre a página, clica no ícone e
escolhe o destino: colar no Figma, baixar o arquivo de captura ou
mandar direto pro arquivo aberto. Sem conta, sem servidor no meio —
a captura acontece no navegador dele.

## O que faz por dentro

1. **Content script** lê o DOM renderizado da aba ativa: árvore de
   elementos, estilos computados, textos, imagens e vetores (ícone
   SVG vira vetor de verdade, não imagem).
2. **Conversão** pro mesmo modelo intermediário das outras peças:
   flex/grid viram Layout automático, cores e fontes viram estilos
   nomeados quando dá pra reconhecer o token.
3. **Entrega** no formato que o plugin do Figma consome, pra colar
   ou importar sem etapa manual.

JS/TS puro, como toda extensão: um código só pros dois navegadores,
com a camada de compatibilidade (Manifest V3 no Chromium, o
equivalente no Firefox) isolada num canto.

## Limites

- **Só o visível**: captura o estado atual da página. Rota que não
  foi aberta, variante que não tá na tela e componente que não
  renderizou não existem pra extensão — análise completa é o
  builder.
- **Sem instâncias de verdade**: sem ler o código-fonte, ela não
  sabe que aqueles três botões são o mesmo `Button` do shadcn/ui.
  Vira frame fiel, não sistema de componentes.
- **PC fraco**: roda no navegador do usuário; captura e conversão
  têm que ser leves. O pesado, se um dia precisar, vai pro
  [server](../../server/README.md) — por hora, não precisa.
- **Página hostil**: canvas, WebGL e vídeo não têm DOM pra ler;
  nesses trechos, o fallback é imagem do trecho renderizado.

## Estado

A construir. O desenho tá definido (papel, fluxo e limites acima) e
o modelo de destino é o mesmo do plugin/builder; falta o código —
content script, conversão e empacotamento pros dois navegadores. A
distribuição já tá pronta no CI: tag `v*` gera o zip da extensão na
GitHub Release.
