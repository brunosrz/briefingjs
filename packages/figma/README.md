# briefing — figma

O plugin do Figma é a única peça que anda nos **dois sentidos**:
exporta o design pra código (figma to code) e importa pro Figma
(code to figma) — de uma URL ou do bundle gerado pelo
[builder](../builder/README.md). É também a peça mais antiga do
briefing: nasceu no Vectora, importando o frontend React + Tailwind
inteiro sem redesenhar nada.

## Papel

- **Figma → código**: lê o design aberto — componentes, variantes,
  variáveis, Layout automático — e gera código React + Tailwind a
  partir do mesmo espelho que o builder criou. Componente no Figma
  vira componente no código, não uma pilha de `div` absoluta.
- **URL → Figma**: o usuário cola uma URL e a página entra no Figma
  como camadas editáveis, sem screenshot.
- **Bundle do builder → Figma**: importa o resultado da análise
  completa do projeto — variáveis do theme dark/light, conjuntos de
  componentes com variantes e telas montadas com **instâncias** dos
  mesmos componentes. Nada duplicado: mudou o componente, muda em
  todo lugar, igual no React.

O que ele **não** faz: analisar projeto nem buildar. Quem encaixa
no sistema de build do projeto (Nitro, Turbo, Vite...), aproveita o
processo e entende todos os componentes e telas é o builder — a
extensão de build do briefingjs; o plugin recebe o artefato pronto
(bundle/`.fig`) e materializa no canvas.

## Como o usuário usa

Instala o plugin no Figma (comunidade ou importação local do
`manifest.json` no Figma desktop), abre o arquivo e roda:

1. **Importar bundle**: seleciona o arquivo gerado pelo builder, o
   painel valida, mostra progresso e deixa escolher os tamanhos de
   tela (mobile, tablet, laptop, widescreen).
2. **Importar de URL**: cola a URL, a página é capturada e montada
   no canvas.
3. **Exportar pra código**: seleciona o frame/componente e recebe o
   código gerado.

## O que faz por dentro

- `code.js` — o plugin em si: cria a coleção de variáveis do theme,
  os conjuntos `ui/*` literais das classes Tailwind com variantes e
  Layout automático, e as telas com instâncias. Registro único de
  componentes: quem usa, instancia — nunca copia.
- `ui.html` — painel de importação: validação do bundle, progresso
  e seleção de tamanhos.
- `scan.mjs` — o scanner que nasceu junto: lê o theme de
  `src/styles.css` (dark/light), os componentes e as telas, monta o
  grafo de dependências (quem usa quem) e ordena a importação —
  componente base primeiro, quem usa depois, tela por último. É o
  embrião do builder.
- `test-mock.js` — testes com mock da API do Figma, sem abrir o
  Figma.
- `manifest.json` — manifesto do plugin.

## Limites

- **JS/TS obrigatório**: o sandbox do Figma não roda outra linguagem
  (sem DOM no código principal; a UI é um iframe HTML). Não tem
  Python, Rust nem binário aqui dentro.
- **PC fraco**: o Figma roda no navegador, então o processamento
  pesado não pode morar no plugin. Captura e conversão pesadas são
  do builder (local) ou, no futuro, do [server](../../server/README.md);
  o plugin só materializa nós no canvas.
- **Rede**: hoje o manifesto declara `networkAccess: none` — o
  plugin não fala com servidor nenhum. Importar de URL vai exigir
  abrir esse acesso (e decidir onde a captura roda).

## Estado

Código real, herdado do Vectora e já limpo pelo lint do repo.
Scanner e importação validados em partes — componentes `ui/*` com
variantes e Layout automático, telas com instâncias, testes com
mock passando. O plugin também importa o **bundle do builder**
(`briefing build`): theme vira variáveis claro/escuro, componentes
criados uma vez a partir do modelo capturado, telas com instâncias e
Layout automático a partir dos estilos computados — testado com mock
(`test-bundle.js`), ainda não no Figma real. O que falta pra ser entrega de verdade: rodar a
importação completa de ponta a ponta no Figma real, do lado dos
concorrentes, e medir onde estamos atrás. Exportar pra código e
importar de URL ainda são desenho, não código.
