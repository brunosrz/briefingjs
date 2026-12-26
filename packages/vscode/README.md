# briefing — vscode

Extensão do VS Code que roda o [builder](../builder/README.md) pelo
editor: **código → Figma com análise completa do projeto**, sem sair
do VS Code, sem instalar package na mão e sem decorar comando. O
builder é a extensão do briefingjs pros sistemas de build (Nitro,
Turbo, Vite...), que em vez de buildar código builda Figma; esta
peça é a casca de editor em volta dele — a mesma análise, todos os
componentes e telas, com a porta de entrada onde o desenvolvedor já
tá.

## Papel

**Só código → Figma**, igual ao builder. O sentido inverso (Figma →
código) é do [plugin](../figma/README.md); capturar página aberta é
da [extensão de navegador](../navegador/README.md). A extensão do VS
Code não tem motor próprio: ela é a casca de editor em volta do
builder, e tudo que o builder suporta
([`../../docs/COMPATIBILIDADE.md`](../../docs/COMPATIBILIDADE.md) —
React, Vue, Tailwind, Radix, shadcn/ui e o resto) vale aqui.

O que ela adiciona em cima do builder puro:

- **Contexto do editor**: sabe qual workspace, qual arquivo e qual
  componente tá aberto — dá pra mandar um componente só, a tela da
  rota atual ou o projeto inteiro.
- **Feedback onde o código tá**: progresso, erro de build e aviso de
  componente não reconhecido aparecem no painel do editor, com link
  pro arquivo e linha que causou.
- **Sem terminal**: quem não quer rodar `briefing build` na mão clica
  e pronto; quem quer, continua podendo.

## Como o usuário usa

Instala a extensão (marketplace do VS Code ou `.vsix` da GitHub
Release), abre o projeto e roda o comando na paleta — ou clica no
ícone na barra lateral. Escolhe o escopo (componente aberto, projeto
inteiro), acompanha o progresso e recebe de volta o mesmo resultado
do builder: arquivo pronto pra usar no Figma, se possível um `.fig`
gerado direto.

## O que faz por dentro

1. **Detecta o projeto** aberto no workspace: framework, gerenciador
   de pacotes e comando de dev/build — a mesma detecção do builder.
2. **Invoca o builder** como processo, no workspace do usuário,
   herdando o ambiente dele (Node/Bun, variáveis, monorepo).
3. **Traduz a saída** pro editor: progresso na barra de status, logs
   no painel de saída, erros como diagnósticos clicáveis.
4. **Entrega o artefato** e oferece abrir no Figma ou revelar o
   arquivo gerado.

JS/TS obrigatório, como toda extensão do VS Code. Backend em outra
linguagem só via processo externo — e é exatamente isso que o
builder já é, então a extensão fica fina de propósito.

## Limites

- **Depende do builder**: sem ele pronto, a extensão é só casca.
  Por isso o foco do projeto é o builder primeiro; esta peça vem
  depois, reaproveitando tudo.
- **Só VS Code e derivados** que aceitam o mesmo formato de
  extensão. Outro editor, outro pacote — o motor continua o mesmo.
- **Build do projeto roda local**: se o app do usuário é pesado de
  buildar, é a máquina dele que sente. O [server](../../server/README.md)
  é a saída futura pra isso; por hora, não precisamos dele.

## Estado

A construir, depois do builder. Papel e desenho definidos acima; a
distribuição já tá pronta no CI — tag `v*` gera o `.vsix` na GitHub
Release assim que houver código pra empacotar.
