# Site de referência — a régua de todos os labs

## Ordem de geração — componentes primeiro, página única por último (2026-12-28)

Modelo vigente (issue #4): **detecta** framework, builder e libs pelos
contratos TypeScript (`src/frameworks/`, `src/builders/`, `src/libs/`,
tipos em `src/vtypes/`); **gera componentes e variantes primeiro**
(componente reativo como o Playground é uma seção com variantes por
aba/estado, não páginas regeneradas); **paleta como variáveis/modes**
ligadas em todos os nós, sem cor solta; **idioma dentro da página**
(variável de texto + auto-layout absorvendo diferença de tamanho);
**animações do código** (Motion ou o sistema que for: duração, easing,
spring, gatilho) viram **troca de variante com Smart Animate** e
actions do Figma; **página única por último** por rota — uma só,
com os componentes e os 3 frames (mobile, tablet e pc) organizados
nela, frames montados com instâncias (Bruno, 2026-12-28). Tema não
gera página nem frame, idioma não gera página nem frame, opção de
componente não gera página nem frame; breakpoint só separa frame
dentro da página única. Nomes de pastas/arquivos do export só
em inglês (`briefingjs.fig`, `palette/`, `report.md`, `proof.txt`).

Estado honesto: esta ordem é o desenho aprovado em 2026-12-28 e os
checks dela na issue #4 seguem **em aberto** — a `src/` ainda emite
pelo modelo antigo (tela por combinação, as 35 telas), aposentado
como modelo, e a refatoração entra em um único PR no topo da stack,
commit a commit em TDD. A suíte de testes do modelo antigo foi
removida nesse primeiro commit; teste novo entra vermelho antes do
código. Prova de fidelidade continua sendo o Figma real da emissão
atual, clicando tema, idioma e aba na página única, com veredito de
animação separado do de frame — teste verde não prova export.

Todos os projetos em `labs/` são laboratórios brunosrz: o mesmo
portfólio, refatorado pra melhor a partir do brunosrz.com. Do site
atual entram só a **paleta de cores e os texts**; o resto é a versão
que ele deveria ser — animações, estados, Monaco, grafo, playground.

Motivo duplo: demonstrar capacidade multi-stack (auditoria completa
de quem entrega; programador hoje entrega feature com qualidade e
agilidade, não digita código) e servir de bateria de teste do
briefingjs. Como o briefingjs é uma extensão pros sistemas de build, cada
lab é também uma bancada de um motor: o mesmo site buildado por
Nitro/Vite, Turborepo, webpack e o resto, com o briefingjs encaixando em
cada um. Mesmo conteúdo, mesma estrutura, mesma paleta em todas as
stacks — o bundle gerado tem que sair equivalente, diferença é bug
do builder.

## Estrutura da página

1. **Header** fixo: logo, navegação, dropdown, toggle claro/escuro,
   botão de contato.
2. **Hero**: apresentação do Bruno, título grande, texto, dois CTAs,
   animação de entrada.
3. **Projetos**: cards repetidos (componente + instâncias) com badge,
   ícone e link — só projeto público/open source: Vectora, briefingjs,
   bau-de-berries, AbilitySystem, hotel, Vectora Bot.
4. **Trajetória**: frentes paralelas clicáveis da trajetória real
   do Bruno — nada de fases encerradas em linha do tempo. Cada
   frente tem início (dado real do repo) e segue ativa em 2026,
   com barra do início até hoje, sem ponto final: Vectora como
   produto principal (desde mai/2026), sistemas offline-first e
   jogos/Godot (desde 2025), web/produtos públicos (desde
   out/2026) e briefing como uma frente entre várias (desde
   dez/2026, a mais nova — nem de longe a principal). Detalhe da
   frente selecionada e **frente preservada após reload** — é isso que
   prova o papel do estado (Zustand com persist/Pinia/RxJS/
   stores/JS vanilla + localStorage, conforme a stack). Nada de
   contador solto, tabs decorativas nem texto genérico de "como
   eu trabalho". A permanência vale pra página inteira, não só
   pra trajetória: aba ativa, código editado, saída rodada,
   terminal, markdown, ordem arrastável, grafo, PDF, idioma e
   formulário voltam como estavam após o reload.
5. **Formulário** de contato validado: input, select, checkbox,
   textarea.
6. **Dialog** de contato/começar e **dropdown** no header.
7. **Gráfico + tabela** de dados dos repos/tecnologias.
8. **Carrossel** de depoimentos ou projetos.
9. **Playground** (seção final, detalhe abaixo).
10. **Footer** completo com links e ícones sociais.

Theme claro/escuro com variáveis CSS em tudo. Responsivo por
proporção, mínimo nas imagens, grid quebrando quando não couber.

## Playground

Playground no fim da página, em abas, com a chamada "Mexa, quebre,
recarregue": cada aba é um pedaço do que o Bruno constrói, rodando de
verdade na página, e o estado sobrevive ao reload. Cada stack entrega
o equivalente com a biblioteca dela. Conteúdo sempre relacionado ao
trabalho do Bruno — Vectora numas, outros projetos open source
noutras.

1. **Editor (Monaco)** — código real editável com syntax highlight e
   tema seguindo o claro/escuro; abas de arquivos de projetos
   diferentes (Vectora, briefingjs, AbilitySystem); botão rodar executando e
   mostrando a saída ao lado.
2. **Terminal (xterm)** — terminal interativo com comandos `help`,
   `sobre`, `projetos`, `stack`, `contato` respondendo com a
   trajetória dele, e um `briefing build` simulado.
3. **Grafo** — mapa real do ecossistema renderizado como o
   Obsidian: grafo de força com todos os nós na mesma tela
   (repo → áreas, apps/pacotes/crates e módulos de verdade,
   Vectora → frontend/backend → chat, integrações,
   workbenches...), nós menores nos níveis profundos, rótulos
   aparecendo conforme o zoom e câmera que anima até o nó
   clicado e os vizinhos, sem trocar de tela. Painel lateral
   com count de arquivos, linguagens, dependências e link.
   Os dados vêm de um grafo gerado fora do
   site, manualmente, a partir dos clones locais
   (`tools/build-graph.py` → `grafo.json` commitado); repo sem
   clone entra sem filhos, sem estrutura inventada. Só projeto
   público/open source aparece.
4. **Markdown** — README real de um projeto renderizado, editável ao
   vivo a partir de textarea.
5. **PDF (pdfjs)** — relatório técnico do briefing em PDF gerado na
   hora, várias páginas com títulos, métricas e tabelas. Viewport
   de altura fixa, igual ao do grafo: o zoom amplia a página
   dentro dele (roda do mouse ancorada no cursor, pinch e botões),
   arrastar navega (pan limitado às bordas) e o card nunca cresce
   com o zoom. Navegação anterior/próxima e zoom flutuam dentro do
   PDF, estilo player de vídeo: aparecem ao passar o
   mouse/tocar/focar e somem depois de um tempo parado (página,
   zoom e pan persistem; trocar de página mantém o zoom e volta o
   pan pro começo; trocar PT/EN regenera o relatório no idioma).
6. **Dados** — tabela ordenável/filtrável dos repos (nome, stack,
   estrelas, última atividade) + gráfico de linguagens/tecnologias,
   estado compartilhado mudando os dois.
7. **Jogo** — a Cobrinha do Bruno (jogos-godot) refeita no canvas:
   tabuleiro 18×18, comidas e obstáculos em quantidade configurável
   (controles persistentes), pontos = tamanho, cronômetro com
   melhor tempo, as 3 músicas originais revezando (volume com
   slider, 50% de fábrica, e mute — tudo salvo), teclado
   (setas/WASD, espaço pausa junto com a música) e toque. Toda
   partida nasce pausada, tabuleiro já gerado, com instrução de
   continuar na tela; recorde e melhor tempo só consolidam quando
   a partida acaba, pra evolução entre partidas ficar visível.
   Recorde, tempo, opções e partida no estado persistente.

## Por stack

Listas completas em `labs/<stack>/README.md` e
[STACKS-DE-TESTE.md](STACKS-DE-TESTE.md). A TanStack é a stack
real do Bruno (Vectora); as demais miram nela entregando as mesmas
coisas com alternativas e variedade máxima de biblioteca —
dependência pode repetir entre stacks, framework não.
