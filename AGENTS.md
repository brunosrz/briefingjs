# Instruções para agentes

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
checks dela na issue #4 seguem **em aberto** até prova no Figma
real. A produção (`emitAll`) emite pelo caminho unificado
(`generateBundleFig`): página única fiel com a mecânica do plano
fundida na mesma mensagem — Playground como component set com
variante por aba e hotspot TEXT do rótulo direto no símbolo
com Smart Animate do timing do CSS (alvo do botão interno do
experimento ampliado nativo 2026-12-28; reaction aninhada não
trocou nem plain e quadro transparente não recebe clique),
locale como
coleção com binding de texto, tema por mode sem âncora explícita
(Escuro inicial) e reactions nos botões reais de tema/idioma.
Não há emissor paralelo de tela por combinação no caminho de
produção; gate do plano reprovado não emite byte. A suíte de testes do modelo antigo foi
removida nesse primeiro commit; teste novo entra vermelho antes do
código. Prova de fidelidade continua sendo o Figma real da emissão
atual, clicando tema, idioma e aba na página única, com veredito de
animação separado do de frame — teste verde não prova export.

## Escopo do repositório

`briefingjs` é um monorepo Bun/TypeScript. O pacote principal fica na raiz, os adaptadores e pipelines ficam em `src/`, os sites de referência ficam em `labs/` e as emissões de exemplo ficam em `export/`.

Antes de alterar uma área, consulte o README correspondente e confirme as afirmações no código e nos testes. Documente como provado apenas o que existe e é exercitado; diferencie implementação, cobertura e plano.

## Comandos

- `scons help`: lista os alvos disponíveis.
- `scons check`: verificações de qualidade configuradas no SCons.
- `scons typecheck`: checagem TypeScript.
- `scons test`: testes TDD do modelo novo, descobertos em `tests/` e
  `tools/*.test.mjs` (sem teste ainda, reporta e passa).
- `scons build-check --tanstack` ou `scons build-check -- tanstack`: build e verificação de um lab.
- `scons dev --tanstack` ou `scons dev -- tanstack`: servidor de desenvolvimento do lab.
- `bun run typecheck` e `bun run test`: alternativas definidas no `package.json` da raiz.

Rode as verificações pertinentes à mudança (pre-commit, typecheck,
testes TDD tocados, build-check quando a emissão mudar) e informe
quais comandos foram executados e o resultado.

## Organização

- `src/core`: contratos e lógica compartilhada.
- `src/builders`: integração com sistemas de build.
- `src/detect`: descoberta e configuração.
- `src/capture`: captura de páginas e estilos.
- `src/emit`: geração dos artefatos.
- `src/compare`: validação e comparação.
- `src/vtypes`: tipos compartilhados.
- `tests/`: testes TDD do modelo novo (a suíte do modelo antigo foi
  removida em 2026-12-28; teste novo entra vermelho antes do código).
- `labs/tanstack`: aplicação de referência React/TanStack, servida com Vite e Nitro.
- `export/<lab>`: resultados gerados de captura/emissão; trate como saída, não como fonte de implementação.

## Regras de mudança

- Preserve TypeScript estrito e os tipos de domínio existentes; evite `any`.
- Mantenha a saída normal do builder intacta e trate a emissão do briefingjs conforme os contratos e gates de segurança existentes.
- Ao mudar comportamento de `src/`, siga TDD: teste vermelho primeiro,
  código depois, no mesmo PR da refatoração; mantenha a documentação
  relacionada coerente com a ordem de geração acima.
- Em `labs/tanstack`, preserve a paridade de conteúdo e estados com `labs/html`; verifique dependências em `labs/tanstack/package.json` antes de afirmar que uma biblioteca está em uso.
- Não edite arquivos gerados em `labs/tanstack/src/routeTree.gen.ts` manualmente. Edite as rotas e deixe o gerador atualizar o arquivo quando o build for solicitado.
- Não altere artefatos em `export/` para corrigir documentação. As saídas podem ser grandes e conter dados derivados; regenere-as apenas quando isso fizer parte do pedido.
- Use caminhos relativos do repositório nos Markdown e mantenha links locais válidos.

## Documentação

Escreva em português claro, com comandos e nomes de arquivo copiados do estado atual do repositório. README de lab descreve a aplicação e como executá-la; documentação em `docs/` descreve arquitetura, evidências e planos. Não promova intenção ou histórico a capacidade atual sem evidência atual.

## Sem worktree (Bruno, 2026-12-28)

Trabalho futuro só no clone principal do repositório, trocando de
branch nele. Nada de `git worktree` nova nem clone paralelo pra
codar: worktree espalha trabalho commitado e nunca pusheado e
arquivo sujo esquecido. Antes de encerrar qualquer bloco, conferir
`git status` e commits à frente do remoto e empurrar o que for
válido na branch certa da stack, sem merge.

## Metodologia de trabalho e prova (Bruno, 2026-12-29)

Esta seção detalha como trabalhar neste repositório e como provar o
resultado. Ela não substitui as regras acima; onde houver conflito, a
correção mais recente do Bruno sobrescreve na hora.

### 1. Direção e comunicação

- Falar em português brasileiro, chamar o usuário de Bruno.
- Escopo novo: recapitular de forma integrada antes de executar.
- "Só conversar" / "não programe agora" é literal: não executar.
- Opinião honesta, sem bajulação; ao avaliar relatório de terceiro,
  não elogiar a ferramenta que o gerou.
- Entrega completa (EPIC), não MVP, salvo direção contrária.
- Parcial proativa sem esperar cobrança: cada conta traz commit
  empurrado (hash), prova rodada e resultado, ou bloqueio concreto
  nomeado. Relatório sem commit, prova ou bloqueio é falha da rodada.
- "Pronto" só após o fluxo completo, conferindo onde o Bruno vai ver
  o resultado. Teste verde não é fidelidade; CI verde não é export
  utilizável.

### 2. Repositório, branches e stack

- Trabalho só no clone principal, trocando de branch nele. Sem
  `git worktree` nova nem clone paralelo.
- `git pull` primeiro, sempre, conferindo branch atual, upstream e
  árvore suja antes de tocar em qualquer arquivo.
- Um PR sempre empilhado no outro, só pelo GH Stack; nunca PR solto
  paralelo. Correção vai no PR aberto dono do escopo, não em PR novo.
- Ao mexer na stack: rebase e push na stack inteira, não só no PR
  alterado. Sincronização de clone só pelo GH Stack.
- PR sempre aberto pronto pra review, nunca draft.
- Merge e decisão final são do Bruno; agente não mergeia.
- Antes de encerrar bloco: conferir `git status`, arquivo sujo e
  commitado nunca pusheado, e empurrar o válido na branch certa.
  Nada válido só local.
- Identificadores em inglês. Export só com nomes de pastas e arquivos
  em inglês, sem duplicar em português. O arquivo exportado é
  `briefingjs.fig`; nome do produto é briefingjs em tudo, todos os
  labs inclusive.
- `old/` é código antigo preservado só como referência: nunca
  modificar, usar ou importar dele; refazer do zero lendo apenas para
  entender comportamento, sem copiar código.

### 3. Investigação antes de concluir

- Investigação profunda, arquivo a arquivo, antes de concluir.
- Reproduzir o defeito antes de corrigir; nomear a causa raiz e o
  dono do invariante onde ele primeiro fica falso.
- Correção na raiz: defeito grande não se tapa com camada
  compensatória, fallback, flag de caso especial ou heurística de
  texto. Refatorar o fluxo do dono do problema, com uma representação
  autoritativa e um caminho de transição só, de forma coerente e
  mínima, sem alargar para limpeza não pedida.
- Preservar mudanças do Bruno e o estado do repositório; trabalho
  sujo de outro bloco não entra no commit alheio.
- Revisar o fluxo inteiro, inclusive falha, cancelamento e
  compatibilidade onde o contrato pede.
- Se sobrar decisão de arquitetura genuína, terminar o independente
  e perguntar só aquilo, de forma específica.

### 4. Tipagem extrema

- Tipagem extrema é vital em tudo: `src/`, labs, `src/libs/`,
  `src/frameworks/`, `src/builders/`, inclusive libs não-visuais e
  placeholders. Nada sem tipagem nem tipagem crua passando `object`
  ou valor sem tipo.
- Referência: `backend/vtypes` do Vectora — tipos por domínio em
  `src/vtypes/`, IDs branded, uniões discriminadas, `JsonValue`
  recursivo, narrowing na borda para JSON externo.
- O pre-commit precisa detectar tipagem crua; gate com prova negativa
  (o sucesso do teste negativo é o erro acontecer).

### 5. TDD e prova local

- Teste novo entra vermelho antes do código, verde depois, com
  negativo do defeito nomeado e regressão com bad path e happy path.
- Suíte inteira (`bun:test`), typecheck strict e biome cobrindo
  `src/`, `tests/` e labs.
- `scons install` e `scons build-check` por lab (html e tanstack no
  mínimo), sem esconder falha; comparador contra gabarito renderizado
  e equivalência html × tanstack (47 telas) quando a emissão mudar.
- Equivalência entre labs é igualdade semântica, não fidelidade
  visual: os dois podem estar igualmente errados contra o site.
- Determinismo, mutação de gate e varredura de segredo quando o bloco
  tocar essas superfícies.
- Informar quais comandos foram executados e o resultado; nunca
  declarar verificação que não rodou.

### 6. Ordem de geração e emissão

1. Detectar framework, builder e libs pelos contratos tipados.
2. Componentes e variantes primeiro: componente reativo (ex.:
   Playground) é component set com variante por aba/estado, não
   páginas regeneradas por opção.
3. Paleta como variáveis/modes ligadas em todos os nós, sem cor
   solta; tema não gera página nem frame.
4. Idioma dentro da página: variável de texto com binding, auto
   layout absorvendo diferença de tamanho; idioma não gera página
   nem frame.
5. Animações do código (Motion ou o sistema usado: duração, easing,
   spring, gatilho) viram troca de variante com Smart Animate e
   actions do Figma. Timing não declarado no código não se inventa;
   limitação nomeada. Troca de variante não pode depender do timing:
   sem timing provado, a interação nasce plain, sem duração forjada.
6. Frames por último e só três (mobile 390, tablet 834, pc 1440),
   montados com instâncias, tudo numa única página do Figma com
   componentes e frames organizados nela. Nada de página por
   breakpoint nem página separada de componentes.
7. Fundo da página sempre `#1d1d1d`. Cor de fundo mora no fill do
   próprio frame, ligada à variável; nunca retângulo separado
   (`screen-background`).
8. Variantes em wrap, não grid: largura que cabe duas e depois
   quebra, cada variante na própria altura, sem altura uniforme
   forçada pela variante mais alta. Editor é a variante default.

### 7. Auto layout: quando usar e quando não usar

- Auto layout do Figma sempre onde puder, configurado certinho
  (direção, padding dos quatro lados, gap, justify, align,
  align-self, wrap, sizing). Temos acesso ao código e ao builder:
  sabemos o que é fluxo e o que não é.
- Container flex/grid/block só liga `stackMode` quando a simulação
  do relayout do Figma reproduz a geometria capturada dos filhos em
  fluxo dentro da tolerância; onde o relayout deslocaria (overlap,
  reverse, z-index divergente, margem variável que spacing uniforme
  não expressa), fica frame livre sem auto layout — fidelidade manda.
- Flutuante (ex.: controle do PDF): posição exata mais ignorar
  layout automático (`stackPositioning=ABSOLUTE`), e auto layout por
  dentro dele mesmo. Absoluto, float, transform e sintéticos
  (pattern, faixas de borda, range) saem do fluxo como ABSOLUTE.
- Box com vários elementos de posições próprias: frame só, sem auto
  layout nenhum.
- Frame da tela e componentes com envolver conteúdo
  (`RESIZE_TO_FIT`/hug) onde o conteúdo preenche exato o tamanho
  capturado; folga distribuída (space-between/center), tamanho fixo
  do CSS, wrap no eixo primário e filho com `flex-grow` seguem
  fixos, porque hug ali encolheria o container.
- Margin auto empurrando para a borda vira grow no irmão anterior;
  `flex-wrap: wrap` em linha única continua WRAP.
- Ressalvas abertas a provar com negativo e comportamento: simulação
  só prova posição no tamanho capturado, não redimensionar nem trocar
  idioma; flex-grow com folga não simulado pode deslocar irmãos;
  hidden em fluxo sem ABSOLUTE empurra irmãos ao ser mostrado; texto
  auto-width com hug pode amplificar em cascata; hug pode ser
  container fixo coincidente que cresce ao trocar EN onde o site
  cortava.

### 8. Componentes, estados e libs

- Identidade única de componente compartilhada por detector, grafo,
  comparador e plano, com referência rastreável plano → subárvore →
  nó gravado e mapa inverso; negativo com componente inventado
  reprovando. Nome genérico não vira componente nomeado por chute.
- Estado capturado como tela não basta: menu, dialog, abas de seção,
  tabela ordenada e afins precisam virar variante/interação do
  componente, como no site.
- Libs específicas (Monaco, xterm, grafo, PDF, canvas, gráfico,
  clip-path) são aproximação nomeada enquanto forem bitmap/texto
  capturado: reduzir bitmap onde o código dá geometria (Monaco com
  sintaxe, xterm como grade de caracteres, grafo como vetor a partir
  dos dados, PDF com páginas como variantes e toolbar ABSOLUTE com
  reactions). Jogo no Figma é não jogável, e isso está bom; o layout
  precisa bater.
- Componente cujo modelo nasce oculto (dialog fechado) precisa nascer
  com conteúdo visível no símbolo, sem vazar para a página.

### 9. Gerar, decodificar e auditar o `.fig`

- Gerar `briefingjs.fig` do bundle real com CSS, do head que está no
  PR. Arquivo sintético não conta como prova; prova é o site real
  exportado, exatamente como a URL original
  (https://www.brunosrz.com/pt-BR/).
- Decodificar os nós do `.fig` gerado e auditar: página única,
  canvas e fundo, componentes e variantes, variáveis e modes,
  bindings de texto, reactions e hotspots, `stackMode`/sizing,
  ABSOLUTE, textos, imagens e fontes. Presença no arquivo não é
  clique provado.
- Gate do plano reprovado não emite byte; sem fallback silencioso
  emitindo arquivo com interação morta.

### 10. Prova no Figma real

- Importar o `.fig` local no projeto da equipe Vectora, nunca
  rascunho. Arquivo `briefingjs` anterior vai para a lixeira;
  "Sem título" e "experimento-temporario" permanecem intactos.
- No editor: página única, componentes organizados, variantes
  visíveis sem vazio, fundo `#1d1d1d`, auto layout e hug conferidos
  na seleção, fill no frame sem retângulo separado.
- Na apresentação a partir do frame pc, clicar de verdade:
  abas do Playground uma a uma conferindo destaque e conteúdo
  trocando; tema claro/escuro nos dois sentidos no mesmo botão;
  EN/PT nos dois sentidos; comparar lado a lado com o site real
  renderizado (texto sem corte nem sobreposição, fonte presente,
  ícones com glifo, controles dentro do frame).
- Prova de comportamento, não só posição: redimensionar frame,
  trocar EN e tema, mostrar/ocultar, conferir que nada desloca nem
  cobre a seção seguinte.
- Print limpo de cada frame quando a prova pede. Sem clique
  respondendo, não declarar pronto.
- Baseline de concorrente: exportar a URL uma única vez com o
  concorrente e congelar (hash, manifest, prints, inventário);
  auditar sempre contra esse baseline, nunca reimportar para auditar.
  Se a tentativa falhar, não repetir sem decisão do Bruno.

### 11. CI, revisão cruzada e conta

- GitHub Actions com workflow completo: pre-commit, testes,
  build-check de todos os labs, comparador e equivalência. Verde
  fora do PR não prova o PR; conferir o head de cada PR da stack.
- Revisão cruzada: a Akane audita o briefingjs arquivo a arquivo,
  com furo e ideia de correção; correção entra no mesmo PR dono do
  escopo. Ressalva nomeada não some de resumo nem de painel.
- Bloco empurrado gera conta com hash, arquivos, validação e camada
  de prova; limitação nomeada (aproximação de lib, fonte faltando,
  animação sem timing, Figma real não provado) fica dita como está.
- No fim de cada bloco: explicar causa raiz, mudança e prova, sem
  declarar verificação não rodada.

### 12. Critério final

O briefingjs só está pronto quando exportar com resultado impecável,
melhor que todos os concorrentes, provado clicando no Figma real e
julgado pelo Bruno. PR mergeado, CI verde e alarme não são fim de
trabalho.
