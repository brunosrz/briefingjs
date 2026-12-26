# makefig

**Código ⇄ Figma, sem redesenhar.** O makefig é multifunção: leva um
app React + Tailwind pro Figma (code to figma) e traz o design de
volta pro código (figma to code). Theme em variáveis, componentes
criados uma vez e reusados como instâncias, Layout automático bem
feito e telas em vários tamanhos. O código continua sendo a fonte da
verdade; o Figma vira um espelho fiel dele — e o caminho de volta
gera código a partir do mesmo espelho.

## O que vamos construir

Quatro peças, um motor só:

1. **Plugin pro Figma** — importa o bundle gerado a partir do código
   (variáveis do theme dark/light, conjuntos de componentes com
   variantes, telas montadas com instâncias) e exporta o design de
   volta pra código. É o código que já existe neste repo (`code.js`,
   `ui.html`, `scan.mjs`), nascido no Vectora.
2. **Package pro site** — pacote TypeScript que o usuário instala
   temporariamente no projeto (`bun add -d makefig`), roda um comando
   de build (`makefig build`, no espírito de `turbo build` /
   `nitro build`) e recebe de volta algo pronto pra usar no Figma —
   se possível, um arquivo `.fig` gerado direto, sem plugin e sem
   localhost manual. No sentido inverso, lê o `.fig`/design e gera o
   código React + Tailwind.
3. **Extensão pra navegadores Chromium e Firefox** — captura a página
   aberta no navegador e manda pro Figma, no espírito do
   [Export to Figma](https://www.exporttofigma.com/).
4. **Extensão pra VS Code** — do editor direto: selecionar um
   componente, rodar o build ou importar do Figma sem sair do VS Code.

## Por que existe

Prototipar na mão cria uma segunda fonte da verdade que apodrece:
botão desenhado na tela não é o botão do sistema, cor copiada não é o
token, espaçamento no olho não é o `gap-2`. Aqui, cada componente é
criado **uma vez** e reusado como instância onde o código usa ele —
mudou o componente, muda em todo lugar, igual no React.

## Concorrência (pra estudar)

- [Export to Figma](https://www.exporttofigma.com/) — extensão de
  Chrome, referência da categoria; o próprio site lista os
  concorrentes, ótimo mapa pra investigar.
- [React Tailwind to Design](https://www.figma.com/community/plugin/1575980360466192568/react-tailwind-to-design)
  — cola JSX + Tailwind, sai frame.
- [Code-to-Figma](https://www.figma.com/community/plugin/1629968321637489252/code-to-figma-react-next-vite-on-figma)
  — captura o app rodando em localhost via pacote complementar.

Nenhum deles promete componente + instância + Layout automático +
variáveis. Mas promessa não é entrega: a meta é rodar a mesma página
por todos e medir onde estamos atrás.

## Estado atual

- Plugin: scanner + importação validados em partes; importação
  completa ainda não rodada de ponta a ponta.
- Package, extensão de navegador e extensão de VS Code: a construir.
- `.fig` direto: formato é ZIP + binário fig-kiwi com schema
  embutido; viável por engenharia reversa, a provar com round-trip.
