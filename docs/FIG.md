# `.fig` direto — estudo, divergências e correção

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
checks dela na issue #4 seguem **em aberto** — a emissão do bundle
ainda é pelo modelo antigo (tela por combinação, as 35 telas),
aposentado como modelo, e a refatoração entra em um único PR no topo
da stack, commit a commit em TDD. A suíte de testes do modelo antigo
foi removida nesse primeiro commit; teste novo entra vermelho antes
do código. Prova de fidelidade continua sendo o Figma real da
emissão atual, clicando tema, idioma e aba na página única, com
veredito de animação separado do de frame — teste verde não prova
export.

### Schema de variant/reaction/binding sem login (2026-12-28)

O bloqueio "faltam ids de variant set, reaction e binding de texto,
esperar login Figma" era defeito nosso, não falta de sessão: o
schema kiwi hardcoded era subconjunto sem esses campos e o `readFig`
descartava o schema embutido no arquivo, então não havia caminho de
descoberta. Correção na raiz, em três peças:

- `readFig` devolve o `schema` decodificado e
  `tools/fig-schema.mjs` compara o schema de qualquer `.fig` com o
  `FIG_SCHEMA` da emissão (ausente/divergente, campo a campo).
- Os ids entraram de fonte pública extraída de `.fig` reais: o
  schema publicado pelo grida (`gridaco/grida`,
  `.ref/figma/fig.kiwi`, Apache-2.0, snapshot de dezembro de 2025,
  lido em 2026-12-28), validado contra ids já provados neste repo
  (`effects=43`, `dashPattern=13`, `symbolData=113`,
  `variableSetModes=312`, `colorVar=21` — todos batem). Só fatos do
  formato foram usados, nenhum código copiado. Component set não é
  `NodeType`: é `FRAME` com `isStateGroup=225`,
  `componentPropDefs=266`, `stateGroupPropertyValueOrders=238`, e
  cada variante é `SYMBOL` filho com `variantPropSpecs=483`.
  Reaction é `prototypeInteractions=226` (`PrototypeInteraction` →
  `PrototypeEvent`/`PrototypeAction`, `TransitionType.SMART_ANIMATE=24`,
  `NavigationType.SWAP_STATE=3`,
  `ConnectionType.SET_VARIABLE_MODE=8` com `targetVariableSetID=27` e
  `targetVariableModeID=28`). Binding de texto é
  `parameterConsumptionMap=445`, entrada sem `nodeField`, com
  `variableField=TEXT_DATA (11)` e alias pra variável `STRING`
  (experimento nativo baixado 2026-12-28, chip `titulo` aparece;
  `variableConsumptionMap=307` era o mapa errado).
- `src/emit/plan-fig.ts` (`generatePlanFig`) emite o plano: coleções
  `palette`/`locale` com modes, component set com variante por aba e
  identidade de camada, instâncias com
  `componentPropAssignments=268`, reactions de troca de variante e
  de set-variable-mode, texto ligado à variável do locale e só 3
  páginas (mobile/tablet/pc). Prova local é round-trip pelo
  `readFig` (`tests/plan-fig.test.mjs`); importar e clicar no Figma
  real continua sendo a prova que falta, agora sem depender dela
  pra emitir. A primeira prova real (2026-12-28) **falhou sem
  maquiagem**: importou, mas renderizou colapsado/invisível, tabs
  sem filhos nem interação e 4 set-variable-mode conflitantes no
  clique do quadro — os nós do plano nasciam sem
  `fillPaints`/`fillGeometry`, camadas vazias e reactions no frame
  da página. Correção na raiz: caixa desenhada como a emissão
  antiga (tamanho, fill, `fillGeometry`, texto com
  `fontName`/`characters`/fill), aba como nó com filho de texto e
  reaction de troca de variante no nó da aba alvo, controles
  separados de tema/idioma com uma action cada e altura do frame
  nascendo do conteúdo; regressão coberta em
  `tests/plan-fig.test.mjs`. A segunda prova real (2026-12-28)
  melhorou a renderização e a primeira troca de aba funcionou, mas
  expôs três defeitos: só a variante de origem tinha reaction
  (a partir da terminal, graph/game não trocavam), controles de
  tema/idioma clicáveis sem efeito visível (superfícies renderizadas
  com paint literal sem `colorVar` e sem âncora de mode) e abas
  cortando no mobile (variante de 640px instanciada em 358px).
  Correção na raiz: a animação do código expande pro grafo completo
  de pares ordenados entre variantes (gate `interaction.graph`
  reprova grafo parcial), toda superfície/texto renderizado nasce
  com paint ligado via `colorVar` e âncora `variableModeBySetMap`
  das coleções palette/locale nos nós da página, e a variante nasce
  na largura útil do mobile com a barra de abas em grade que cabe.
  A terceira prova real (2026-12-28) confirmou abas em cadeia
  (editor→terminal→graph→game) e mobile cabendo, mas theme dark e
  locale en seguiram sem efeito visível: a âncora era a causa. A
  doc oficial do Figma (variable modes in prototypes) diz que a
  action set-variable-mode muda o mode da **página** e só alcança
  objetos com mode **Auto**; mode explícito num objeto continua
  valendo pra ele e pros filhos, vencendo a action. Ancorar todo
  nó da página no primeiro mode anulava o clique. Correção na
  raiz: emissão do plano sem `variableModeBySetMap` em nenhum nó
  (página Auto, mode inicial = primeiro da coleção), com regressão
  em `tests/plan-fig.test.mjs` afirmando ausência de âncora e
  action apontando pro guid exato da coleção/mode definidos. A
  âncora da emissão antiga segue certa no modelo dela (tela fixa
  por tema, sem action). A quarta prova real (2026-12-28), já sem
  âncora, seguiu sem recolorir nem trocar texto, com as abas ok.
  Investigação campo a campo contra a emissão antiga, o schema
  grida e a doc oficial: coleções/modes/valores, `colorVar`,
  binding de texto e a action (`SET_VARIABLE_MODE=8`,
  `targetVariableSetID=27`, `targetVariableModeID=28`) conferem.
  Hipótese da época — plano Starter da Vectora sem variable modes
  em protótipo — foi **refutada pela prova real de 2026-12-28**
  (head `816809e`): o tema clicou de verdade escuro→claro na
  mesma equipe Starter. O que não trocou foi idioma (textos
  seguiram pt) e abas do Playground na instância. Causa do
  idioma achada no `.fig` decodificado: a entrada do
  `variableConsumptionMap` ia com `nodeField: 0`; o `nodeField`
  é o id do campo do nó que segura o valor ligado
  (`textData=42` no NodeChange, como nos demais campos ligados),
  e com 0 o Figma ignora o binding. Corrigido pra 42 nos dois
  emissores, com regressão em `tests/unified-emission.test.mjs`.
  Reactions passaram a sair no formato que o Figma escreve
  (`isDeleted=false`, `stateManagementVersion=1` presentes, como
  nos `.fig` reais de fixture), que é o formato do `SWAP_STATE`
  das abas; a troca de aba na instância segue prova no Figma
  real. Prova seguinte (head `72fb644`): tema trocou, EN e abas
  não. Comparação com fixtures reais de protótipo: toda reaction
  real traz `easingFunction` (bezier do preset) junto do
  `easingType` — a nossa só emitia pra `cubic-bezier` literal do
  CSS, e o `ease` das abas saía sem. Presets CSS agora emitem a
  bezier sempre. E o nome das variáveis locale vinha do caminho
  DOM com índice entre colchetes (`topo-inner[0]/a[0]`), fora do
  charset de nome de token; a Theme, que clicou, usa nomes
  simples. Nome emitido sanitizado (`[0]` vira `-0`, ponto vira
  hífen), regressões em `tests/unified-emission.test.mjs`.
  Clique EN/aba segue prova no Figma real.
  Prova seguinte (head `d390ae2`, arquivo
  `fwOTSuxqiAQh8U6Hz3bMxF`): interactions EN e Terminal existiam
  no painel Protótipo, mas o hero não mostrava variável ligada e
  a aba não trocava na apresentação. Causas achadas no `.fig`
  decodificado, não no formato do binding (entrada
  `variableConsumptionMap=307`, `nodeField=42`,
  `variableField=TEXT_DATA`, alias STRING e scopes
  `TEXT_CONTENT` conferem com schema grida e FigCraft;
  `parameterConsumptionMap=445` é mapa de prop de componente,
  não de variável): (1) o h1 fiel funde dois spans traduzíveis
  num TEXT só e o binding casava texto base exato de uma string
  — hero nunca ligava. Binding agora casa texto normalizado
  (quebra de linha muda por breakpoint) e nó fundido de vários
  spans liga numa variável combinada com os valores de todos os
  spans em cada idioma; ambíguo segue literal nomeado. (2) A
  definição VARIANT do set nascia com `initialValue` de texto e
  a instância com assignment de texto pra ela — nenhum dos dois
  existe no formato real: definição nasce com `initialValue`
  vazio, `preferredValues=8` presente e `varValue` STRING vazio,
  e quem diz a variante é o `symbolID` da instância, sem
  assignment. Regressões em `tests/unified-emission.test.mjs` e
  `tests/plan-fig.test.mjs`; clique EN/aba segue prova no Figma
  real.
  Prova seguinte (head `7c54c69`, arquivo
  `H14lYtv1ZhHF86rrg0nA7C`): propriedade `tab=editor` e interação
  Terminal presentes no painel, locale com 144 variáveis pt/en
  corretas mas coluna en desabilitada na UI (limite do plano
  Gratuito/Starter pro segundo mode é a leitura consistente), e
  hero na instância sem chip de variável. Defeitos corrigidos na
  raiz: valor STRING com quebra de linha de layout colava palavras
  no painel ("ideiascomplexas") — valor de variável é conteúdo
  numa linha, spans da combinada unidos por um espaço; `ease` do
  CSS saía `INOUT_CUBIC` com a bezier do `ease` (par
  inconsistente) e agora sai `CUSTOM_CUBIC` com a bezier exata;
  set publishable nos dois flags, no layout que o FigCraft
  validou no Figma. O binding de texto em si confere campo a
  campo com o exportador do FigCraft (`variableConsumptionMap`,
  `nodeField=42`, `variableField=TEXT_DATA`, alias STRING) — e o
  próprio FigCraft registra que binding string não aparecia
  ligado no Figma real e a correção não foi checada lá; o delta
  visível era `variableScopes: [TEXT_CONTENT]` presente, que o
  FigCraft omite nas STRING, então locale sai sem scopes.
  hero pc vive dentro da instância Hero e a coluna en
  desabilitada é limite de plano — chip no hero e clique EN/aba
  seguem prova no Figma real, conferindo também o hero no
  componente principal e no frame mobile (inline).
  Prova seguinte (head `073cb2c`, arquivo
  `KbNb4xgfrVvgNtcBinNgl3`): chip do hero presente, EN trocou
  parcial (nav Projetos/Trajetória, cards e terminal seguiram
  pt), tema trocou, abas Terminal/Grafo não. Diff contra o
  experimento nativo: lá a reaction mora na raiz do símbolo,
  copiada pra instância, action plain (só
  `transitionNodeID`/`connectionType`/`navigationType`); a nossa
  morava no FRAME transparente do botão dentro da variante, com
  `transitionShouldSmartAnimate` que nem o nativo nem o
  FigCraft escrevem, e o clique cai no TEXT do rótulo, sem
  reaction. Correção: mesma troca no botão e em todo TEXT
  descendente, action sem esse campo, Smart Animate com
  duração/easing do CSS mantido. Locale parcial tinha causa no
  casamento: mesmo texto base em vários lugares ("Projetos" na
  nav e no eyebrow, "Ver projeto" em cada card) virava ambíguo
  e nunca ligava mesmo com tradução idêntica — duplicado só é
  ambíguo se as traduções divergirem; e linha do terminal com
  prefixo literal fundido ("01 visão de produto") entra na
  variável combinada com o literal nas bordas. No bundle real:
  binding 241 → 401 textos, duplicado sem ligar 161 → 0.
  Clique aba/EN dessa emissão segue prova no Figma real.
  Prova seguinte (head `d22e45f`, arquivo
  `xhYypcjd4BSokG3AWqvRlJ`): EN cobertura alta e tema ok, abas
  seguiram sem trocar mesmo com reaction no botão+texto.
  Experimento controlado: último diff contra o nativo
  decodificado é a action plain (só
  `transitionNodeID`/`connectionType`/`navigationType`, sem
  transition/duração/easing) na raiz do símbolo. Raiz não serve
  pras abas (seis alvos distintos num nó só), então isola-se a
  variável transition: mesmo placement botão+texto, action
  plain idêntica à nativa; timing do CSS registrado na
  limitação/manifesto. Smart Animate só volta depois que a
  troca plain provar clicando no Figma real.
  Prova seguinte (head `8f59b38` plain): aba seguiu sem trocar.
  Experimento ampliado nativo baixado em 2026-12-28
  (`experimento-temporario.fig`, 15 nós): botão interno
  BOTAO1/BOTAO2 é filho **direto** do SYMBOL da variante e
  troca nos dois sentidos com Smart Animate na UI, action plain
  no arquivo (sem transition/duração/easing); raiz da variante
  padrão também tem reaction, copiada pra instância com o mesmo
  id. Diff completo contra o nosso head: reaction nossa morava
  aninhada (`div.tabs>button>TEXT`), set clonado do símbolo
  carregava `isSymbolPublishable` e `frameMaskDisabled=true`
  (nativo: set só `isPublishable`, mask false) e variante
  carregava `isPublishable` (nativo: só `isSymbolPublishable`).
  Correção: hotspot transparente direto no símbolo sobre cada
  botão real, flags do set/variante como o nativo, e Smart
  Animate restaurado com timing do CSS (180ms ease,
  `CUSTOM_CUBIC` com bezier exata, sem
  `transitionShouldSmartAnimate`). Prova seguinte (head
  `d08cb5c`, arquivo `5eolxDFlT8phLwtdyQiH4G`): interaction
  presente no componente e na instância (`tab=editor`), clique
  na apresentação não trocou. Diff do alvo: BOTAO1/BOTAO2
  nativos são TEXT com fill opaco visível; nosso hotspot era
  FRAME com fill 0% — quadro transparente não recebe clique
  de protótipo. Correção: hotspot é clone fiel do TEXT do
  rótulo real (caracteres, fonte e fill iguais, sobre o
  rótulo), filho direto do símbolo, reaction Smart Animate
  180ms. Clique na instância segue prova no Figma real.
  Experimento de 6 variantes baixado em 2026-12-28
  (`experimento-temporario.fig`, 28 nós, ciclo a→b→c→d→e→f→a
  trocando inteiro no Figma real) diffado exaustivamente contra
  o head `d6fb9ef`: set nativo com dash/corner/stroke roxo e
  geometria (visual do editor, não emitido), `version`/
  `userFacingVersion` distintos por set/variante
  (`5:179`..`5:185`; os nossos eram todos `"1:1"`),
  `propDefId` hasheado e `sortPosition='"'` (o nosso era guid
  sequencial com `sortPosition="!!!!"`; painel reconhecia
  `tab=editor`, então só o sortPosition foi alinhado), variantes
  com `fillPaints` branco invisível e `frameMaskDisabled=true`
  (as nossas: lista vazia), TEXT da aba com constraints
  `SCALE`/`SCALE` e `autoRename=true` (hotspot nosso:
  `MIN`/`false`), action plain só com
  `transitionNodeID`/`connectionType`/`navigationType` (a nossa
  carrega Smart Animate 180ms do CSS — delta intencional da
  missão de animação, combinação segue sem prova), reaction
  também na raiz do símbolo copiada pra instância com o mesmo
  id (resíduo da criação: aponta pra `tab=b` em 5 variantes e
  falta na `tab=b`; o ciclo provado é pelo TEXT, então não
  emitimos reaction de raiz), posições de irmão de 1 caractere
  (`!`,`"`,`#`...; as nossas são 4 caracteres ordenáveis) e —
  o delta estrutural — instância nativa com
  `derivedSymbolData=125` (`NodeChange[]` com `guidPath=111` +
  `fillGeometry` de cada descendente do símbolo) e
  `derivedSymbolDataLayoutVersion=196` = 3, campos que o nosso
  schema nem tinha: a instância nascia sem derivado pra mapear
  o hotspot dentro dela. Correção na raiz: schema com
  111/125/196, derivado gerado da subárvore final do símbolo
  pra toda instância (fiel e plano), versões distintas
  derivadas do guid de set/variante, `sortPosition='"'`,
  fill branco invisível em variante/instância sem fill e
  hotspot com `autoRename`. O `SCALE` do TEXT nativo não se
  copia pro hotspot: lá o TEXT era o próprio rótulo e a
  instância tinha o tamanho exato do símbolo; aqui o hotspot
  é clone sobre um rótulo `MIN` e a instância reserva a
  altura da variante mais alta (1059 contra 828 do
  `tab=editor`), então `SCALE` escalava a posição do hotspot
  dentro da instância esticada (~78px pra baixo do rótulo),
  sobrepondo rótulos e tirando a reaction de cima do clique
  (Figma real 2026-12-29, aba sem trocar). Hotspot herda as
  constraints do rótulo clonado. Regressões em
  `tests/unified-emission.test.mjs` e `tests/plan-fig.test.mjs`;
  clique na instância segue prova no Figma real.
  Troca destravou e o conteúdo não (Figma real
  `qwz0NqNATzgiN1icXvjMVQ`, head `047ae45`): sair do editor
  esvaziava o painel, voltar restaurava, destaque ficava no
  Editor e terminal/grafo/jogo nasciam vazios. Causa no `.fig`
  decodificado, não no derivado (que só cobre o símbolo atual
  da instância, como o nativo): painel mostrado com
  descendentes `visible=false` (ocultos por ancestral na
  captura, guard `ownVisible===0` não ligava porque borda/
  status seguiam visíveis), geometria interna estreita
  (terminal 463, pdf 826 contra 1092 do modelo) e clone de
  variante herdando fill/effects do botão ativo e fill do
  rótulo ativo do editor em todas as variantes. Correção:
  painel mostrado liga todos os descendentes e escala a
  geometria horizontal pra largura do modelo; cada variante
  reaplica estilo ativo na própria aba e inativo nas outras
  antes de clonar hotspots. Regressão em
  `tests/unified-emission.test.mjs`; conteúdo clicando segue
  prova no Figma real.
  Miolo vazio com troca funcionando (Figma real
  `usZY8WiWcGaUPOA5fIBatf`, head `1d6f496`): terminal/grafo/
  jogo trocavam, mas o centro do painel vinha vazio. Causa: no
  lab html todo painel está no DOM base, porém oculto e sem
  inicializar (xterm sem texto, grafo em "Carregando", canvas
  sem bitmap, pdf só com a barra); unir só painel ausente
  (caso Radix) mantinha a casca. O miolo real só existe na
  tela de estado da aba. Correção: painel do modelo é
  substituído pelo painel inicializado da tela de estado
  pc/escuro/pt-BR quando ele é comprovadamente mais rico
  (bitmap, texto reconhecido, caixa real), e o canvas do
  pdfjs viaja como bitmap do nó pdf colapsado. EN do miolo:
  strings derivam também de pares de estado nos dois idiomas
  (estados playground capturam pt-BR e en) e de
  `aria-label`/`placeholder`; span fundido com pontuação
  colada segmenta; viewport de editor/terminal liga em
  variável própria com o mesmo corte de linhas/caracteres nos
  dois idiomas, preservando quebra de linha. Regressões em
  `tests/unified-emission.test.mjs`; miolo e EN clicando
  seguem prova no Figma real.
  Quebra de linha em valor locale é fato tipado da captura, em
  todos os caminhos (revisão Akane, 2026-12-28): wrap de prosa
  não viaja no valor (requebrava na caixa base e sobrepunha o
  bloco seguinte); `preserveLineBreaks` (pre/code/textarea,
  white-space pre*, monaco/xterm reconhecidos) mantém a quebra
  na variável direta, na parte de combinada e é o único fato
  que pode nascer variável de viewport — prosa com wrap não
  nasce viewport. `<br>` intencional em prosa (hard break de
  markdown na prévia idem) é run de quebra na emissão fiel e
  fato `lineBreakBefore` no trecho seguinte: a combinada une
  esse trecho com `\n`, não com espaço. Markdown: a fonte é
  textarea (preserva), a prévia são blocos separados
  (h1/p/li/blockquote; quebra semântica é fronteira de nó) e
  hard break dentro do parágrafo cai no caminho do `<br>`. Os
  12 valores com `\n` do arquivo de 2026-12-28 eram 6 variáveis
  × 2 modes: monaco, textarea da fonte markdown, xterm e 3
  viewports derivados do monaco.
  Defeitos reais achados e corrigidos na mesma investigação, sem
  prometer que eram a causa: posição de irmão duplicada entre
  coleções/componentes (contador único por pai no emissor) e
  DOCUMENT/CANVAS divergindo do `rootFields` provado (stroke
  CENTER/BEVEL, sem campos de camada comum), com regressão em
  `tests/plan-fig.test.mjs`.
  Correção do Bruno em 2026-12-28: o export é **uma página só**,
  com todos os frames e componentes nela organizados — o modelo
  components/mobile/tablet/pc em 4 páginas foi reprovado por ele
  na prova real. Emissão do plano refatorada na raiz: canvas único
  com área rotulada de componentes (component sets com variantes,
  grade com espaçamento) e área rotulada de frames (mobile, tablet
  e pc lado a lado, sem sobreposição, instâncias dentro), gates
  `page.single`/`page.single-frames` reprovando segunda página ou
  frame por tema/idioma/estado, e flow starting point no frame pc
  (`prototypeStartingPoint=249`, `prototypeStartNodeID=140` na
  página, schema grida) mantendo mode Auto. Organização e clique
  seguem prova no Figma real, com julgamento do Bruno.
  Corroboração independente: o FigCraft
  (storytold/figcraft, MIT/Apache-2.0, clean-room declarado) escreve
  `.fig` com os mesmos ids (225/226/238/266/267/268/483).
  Limitações nomeadas, sem chute: a combinação
  `SWAP_STATE` + `SMART_ANIMATE` e a escrita de set-variable-mode
  têm ids confirmados em schema extraído, mas montagem e unidade de
  `transitionDuration` (emitimos segundos) não foram provadas em
  escrita conferida no Figma real; no binding de texto, a escolha
  entre os mapas foi resolvida pelo experimento nativo
  2026-12-28: binding de texto é `parameterConsumptionMap=445`
  sem `nodeField`; set/variável nativos trazem
  `isPublishable`/`version`/`userFacingVersion`, set
  `isCollectionExtendable=385`, símbolo `sharedSymbolVersion=126`
  — emitidos. Segundo mode segue Professional: EN pode seguir
  travado no Starter mesmo com binding certo; a cópia de
  `componentPropDefs` com `parentPropDefId` dentro de cada variante,
  vista em kits reais, ainda não é emitida. Cada uma dessas é gate
  de prova no Figma real ou extração de fixture pública, não id
  inventado.
- `generateBundleFig` (`src/emit/plan-fig.ts`) é o fio ponta a
  ponta bundle → plano → bytes: gate reprovado não emite byte e
  devolve falhas nomeadas com as limitações da ponte. Alfa sobre
  token (`color-mix`/opacity: `--surface` a 70%) casa com a
  variável e vira `opacity` do paint ligado — token exato com alfa
  declarado vence token opaco escalado — e cor constante dos dois
  temas emite paint literal em vez de sumir da página.
- Export REAL fiel (Bruno, 2026-12-28 12:53): prova sintética não
  é o site. `generateBundleFig` emite o conteúdo capturado
  (`generateSinglePageFig` em `src/emit/fig-bundle.ts`): página
  única `briefingjs`, componentes nomeados (Header, Footer,
  ContactDialog, Playground — `main` inteiro e aria-container fora)
  organizados acima e frames mobile/tablet/pc dark pt-BR com
  geometria, fills, textos, fontes e imagens capturados. Cor de
  tema de biblioteca (Monaco vs/vs-dark) é constante literal
  nomeada, fora da paleta, sem bloquear. Timing de aba vem da
  transition capturada do botão ou da regra do CSS do código;
  captura com reduced-motion zera a duração. Timing decide só o
  Smart Animate: sem timing provado a troca de aba nasce plain
  (`SWAP_STATE` sem transição, hotspot TEXT direto no símbolo,
  sem campo stack órfão: o símbolo não tem auto layout e
  ignorar layout só existe dentro de pai em fluxo)
  e Smart Animate segue limitação nomeada, sem inventar duração
  nem matar a aba — acoplar hotspot a timing gerou `.fig` com
  zero hotspots quando o bundle foi emitido sem `cssSources`
  (2026-12-29). Tema/idioma
  clicando e component set de variantes do Playground seguem
  prova separada no Figma real.

O `.fig` é o artefato que o briefingjs emite no lugar do código: como
extensão dos sistemas de build (Nitro, Turbo, Vite e demais motores),
o briefingjs aproveita o processo de build do projeto e, em vez de
buildar código, builda Figma — e o arquivo dessa emissão é este
`.fig`, ao lado do bundle JSON e da prova `.txt`. Este documento é o
estudo do formato e das correções do codec.

Estudo feito em 26/12/2026 a partir de duas fontes: o exportador
`.fig` do **FigCraft** (storytold/figcraft + storytold/craft-libs,
lidos pelo GitHub, sem clonar — o export deles é provado importando
no Figma) e um **`.fig` real** exportado pelo Bruno do arquivo dele
("Sem título", versão 110, 2.683 nós, 1.251 blobs, 83 entradas no
ZIP). O nosso `.fig` anterior dava **"Internal error during
import"** no Figma; abaixo está exatamente por quê.

## O formato (conferido no arquivo real)

- `.fig` é um **ZIP**: `canvas.fig` (STORE), `thumbnail.png`,
  `meta.json` (deflate, com `client_meta.background_color`,
  `client_meta.thumbnail_size`, `file_name`) e `images/<hash>`
  (hash SHA-1 em hex, sem extensão). Os headers locais do ZIP real
  trazem tamanhos **zerados com data descriptor** depois dos dados
  (flag bit 3) — leitor tem que ir pelo **diretório central**.
- `canvas.fig`: magic `fig-kiwi` (8 bytes), versão u32 LE (real:
  **110**; o FigCraft escreve **101** e o Figma importa), depois
  chunks com tamanho prefixado: chunk 0 = **schema kiwi** binário
  (deflate raw), chunk 1 = **mensagem** (zstd no arquivo real,
  deflate raw nos antigos e no que a gente escreve).
- Kiwi (Evan Wallace): schema com definições enum/struct/message;
  mensagem é `(id do campo, valor)* 0`; struct é campos em ordem;
  enum é varuint; varint é zigzag LEB128; string é NUL-terminada;
  `byte[]` é comprimento + bytes crus; existem `int64`/`uint64`
  (tipos -7/-8, varuint de até 9 bytes).
- **Float kiwi**: bits do f32 **rotacionados 23 pra direita**
  (expoente primeiro), gravados **little-endian**; se o byte baixo
  do rotacionado é zero, grava **um byte só** (0.0 = `[0]`,
  1.0 = `[127,0,0,0]`).
- A mensagem raiz é `Message`: `type=NODE_CHANGES (1)`,
  `sessionID=0`, `nodeChanges` (campo 4) e `blobs` (campo 6,
  `Blob{bytes}`).
- `nodeChanges` é uma **lista plana** (pais antes dos filhos).
  Cada `NodeChange` (636 campos possíveis no schema real, 680
  definições no total) tem `guid` (**struct** `GUID{sessionID,
localID}`), `phase=CREATED`, `parentIndex` (**struct**
  `{guid do pai, position}` — string ordenável entre irmãos),
  `type`, `name`, `visible`, `opacity`, `size` (`Vector`),
  `transform` (`Matrix` m00..m12), `fillPaints`/`strokePaints`
  (`Paint[]`), `strokeWeight`, `strokeAlign`, `strokeJoin`.
- Tipos reais: `DOCUMENT=1`, `CANVAS=2` (página), `FRAME=4`,
  `ROUNDED_RECTANGLE=12`, `TEXT=13`, `SYMBOL=15` (componente),
  `INSTANCE=16`, `VARIABLE=28`, `VARIABLE_SET=31`.
- Documento é o nó `0:0` chamado "Document", com
  `documentColorProfile=SRGB`; páginas são `CANVAS` filhas dele,
  com `backgroundColor`/`backgroundOpacity`/`backgroundEnabled`.
  Documento e páginas precisam estar **visíveis e opacos**, com
  transform identidade, `strokeWeight=0`, `strokeAlign=CENTER`,
  `strokeJoin=BEVEL` — senão o leitor desenha nada abaixo deles.
- Variáveis e coleções são **nós** numa página interna
  `"Internal Only Canvas"` (`internalOnly=true`, invisível,
  posição `"~"`): `VARIABLE_SET` com `variableSetModes`
  (id/nome/sortPosition) e `VARIABLE` com `variableSetID`,
  `variableResolvedType` e `variableDataValues{entries:[{modeID,
variableData{value,dataType,resolvedDataType}}]}`.
- Instância: `INSTANCE` + `symbolData{symbolID, symbolOverrides,
uniformScaleFactor}`; os filhos vêm do símbolo, não são nós da
  instância.
- Texto: `textData{characters, lines:[TextLineData]}` +
  `fontName{family,style,postscript}`, `fontSize`, `lineHeight`
  (`Number{value,units}`), `letterSpacing`, alinhamentos,
  `textAutoResize`, versões de layout de texto.
- Auto Layout sempre onde puder (Bruno, 2026-12-29): container
  flex/grid/block cujo layout o Figma reproduz nasce com
  `stackMode` HORIZONTAL/VERTICAL, `stackWrap`, `stackSpacing`,
  `stackCounterSpacing`, padding dos 4 lados
  (`stackHorizontalPadding`/`stackVerticalPadding`/
  `stackPaddingRight`/`stackPaddingBottom`),
  `stackPrimaryAlignItems`, `stackCounterAlignItems`,
  `stackChildAlignSelf` quando difere do pai e
  `stackLayoutVersion=1`. Sizing é hug (`RESIZE_TO_FIT`) no eixo
  em que o conteúdo preenche exato o tamanho capturado — envolver
  conteúdo, não tamanho fixo (Bruno, 2026-12-29) — e `FIXED` onde
  há folga distribuída (justify/align-content), tamanho fixo do
  CSS, wrap no eixo primário (a largura fixa decide a quebra) ou
  filho com `flex-grow`. O frame de cada tela (mobile/tablet/pc)
  é Auto Layout vertical com altura hug e largura fixa do
  breakpoint; botão/link abraça o rótulo quando padding + glifo
  reproduzem a caixa. O plano só liga quando a simulação
  (padding, gap, justify, align, wrap) reproduz a geometria
  capturada dos filhos em fluxo; overlap, reverse, transform e
  ordem de pintura divergente ficam absolutos — box com
  elementos em posições próprias é frame sem Auto Layout. Quem
  decide é o código/builder capturado: `flex-wrap: wrap` em uma
  linha só continua WRAP, linha de wrap agrupa por sobreposição
  no eixo contrário (align center muda o topo), margin auto
  empurrando pra borda vira `stackChildPrimaryGrow` no irmão
  anterior transparente. Flutuante (controle do PDF) e sintético
  (pattern, borda, range) saem do fluxo com
  `stackPositioning=ABSOLUTE` (ignorar layout automático) e
  posição exata capturada — só quando o pai tem auto layout;
  sob pai sem fluxo o campo é órfão, estado que o Figma nativo
  nunca emite, e é removido na emissão
  (`stripOrphanStackFields`). Foi esse estado, junto do
  `stackMode` declarado no component set e do dono TEXT de
  reaction fora do `derivedSymbolData` da instância, que
  coincidiu com clique de aba/tema/EN morto e camadas das
  variantes esmaecidas no Figma real (2026-12-29); o arquivo
  anterior, sem esses campos, trocava. O derivado da instância
  agora inclui dono de reaction mesmo sem `fillGeometry` e
  carrega a geometria resolvida de cada descendente
  (`transform`/`size`/`fillGeometry`/`strokeGeometry`/`effects`,
  como o derived nativo): só `fillGeometry` não mapeava a
  subárvore em auto layout da variante na instância e o clique
  morria, então variante mantém auto layout na raiz e na
  subárvore. Margem variável entre filhos (block) vira spacing
  do menor gap mais wrapper `margin` transparente em fluxo com
  o excedente como padding, porque o Figma não tem margem por
  filho; tabela é fluxo (`table`/`tbody` empilham, `tr`
  enfileira). Raiz da variante em auto layout exige o fluxo
  exato: ordem de camada (`parentIndex.position`) igual à
  ordem de fluxo e filho direto fora dele (hotspot sobre o
  rótulo, `border-top`, painel oculto da outra aba) com
  `stackPositioning=ABSOLUTE`; sem isso o relayout da
  instância tira o hotspot de cima do rótulo e a aba morre
  com a variante certa no editor (2026-12-29, após `bf73563`).
  Fundo da tela mora no fill do
  próprio frame, nunca em retângulo separado.
- Camada desenhada carrega o contorno: `fillGeometry`/`strokeGeometry`
  (`Path{windingRule, commandsBlob, styleID}`), onde
  `commandsBlob` é índice em `blobs` e o blob é uma sequência de
  comandos (0 fecha, 1 move, 2 linha, 3 quadrática, 4 cúbica)
  seguidos de pontos f32 little-endian.
- VECTOR carrega também a fonte da geometria:
  `vectorData{vectorNetworkBlob, normalizedSize}` (campo 48).
  `fillGeometry` é cache derivado — inline o Figma renderiza o
  cache, mas a instância deriva o conteúdo do símbolo da rede
  vetorial; sem `vectorData` o ícone nascia vazio na instância
  (sol do header no pc) e visível inline (tablet), com nós
  idênticos. A rede sai dos mesmos comandos finais do
  `fillGeometry`: cabeçalho u32 vértices/segmentos/regiões,
  vértice `styleID u32 + x/y f32`, segmento `styleID u32 +
vértice inicial u32 + handle f32×2 + vértice final u32 +
handle f32×2` (handle relativo ao vértice), região palavra
  `(styleID<<1 | nonzero) u32` + loops de índices de segmento.
  Conferido contra `.fig` real: todo VECTOR tem `vectorData`.

## Onde o nosso divergia (o erro de import)

1. **Float errado**: gravávamos bits rotacionados 1 pra esquerda,
   big-endian, sempre 4 bytes. O schema (sem floats) até parseava,
   mas a mensagem inteira virava lixo a partir do primeiro float.
2. **Schema inventado**: `guid` string, `type` com valores nossos
   (PAGE=1, COMPONENT=3...), `children` aninhado, `fill`/`characters`/
   `layoutMode`/`componentId`/`variables` — nenhum desses campos
   existe no formato. O Figma lê pelo schema embutido, mas procura
   os nomes/ids reais pra montar o documento; sem `parentIndex`,
   sem DOCUMENT/CANVAS de verdade, não há documento pra importar.
3. **Versão 106** chutada, `meta.json` sem `client_meta`.
4. **Leitor de ZIP sequencial**: nem abria o `.fig` real (tamanhos
   zerados + data descriptor).

## O que foi corrigido

- `kiwi.ts`: float no formato real (rotação 23, LE, zero em um
  byte), `int64`/`uint64`, `byte[]` como `Uint8Array`, NUL fora
  das strings. Teste com os bytes conhecidos (0.0, 1.0, 390.5).
- `fig.ts`: leitor de ZIP pelo diretório central; escrita na ordem
  do real (`canvas.fig`, `thumbnail.png`, `meta.json` com
  `client_meta`), versão **101** (a que o FigCraft escreve e o
  Figma importa; o arquivo real atual é 110, mas os campos que a
  gente escreve existem nos dois).
- `fig-bundle.ts`: schema subconjunto **real** (53 definições, só
  o que a gente escreve, nomes/kinds/ids/valores do formato) e
  mapeamento plano: DOCUMENT > CANVAS > telas/componentes,
  SYMBOL/INSTANCE com `symbolData`, TEXT com `textData`,
  `fillPaints`/`strokePaints` (SOLID, GRADIENT_LINEAR/RADIAL com
  stops+transform conferidos no arquivo real, IMAGE com bytes em
  `images/<sha1>`), `stack*` completo, `fillGeometry` com blob de
  contorno (retângulo arredondado e geometria SVG de
  path/circle/rect/line/poly*), theme como VARIABLE_SET (modes
  Claro/Escuro) + VARIABLEs na página interna. Medida CSS vira px
  de verdade (rem/em/%/vw/vh/clamp/min/max/calc) e cor cobre
  hsl/nomeada/color-mix além de hex/rgb.
- `tools/validate-proof.mjs` e testes atualizados pros tipos reais.

## Provas

**Figma real: PROVADO em 2026-12-26** — arquivo importado nos Rascunhos: https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html (histórico das rodadas reprovadas abaixo, sem apagar).
Duas rodadas em 2026-12-26 nos Rascunhos do Figma real (sessão do
Bruno). Na primeira o importador recusou com "Internal error
during import": vínculo paint→variável com
`dataType`/`resolvedDataType` trocados. Na segunda, com tipos
corrigidos e `key`/`assetRef.key` de publicação adicionados, o
arquivo importou (16 frames, 5 componentes), mas o painel
Variáveis disse "Nenhuma variável foi criada neste arquivo" e os
frames claro renderizaram escuros: `key`/`assetRef` endereçam
asset de biblioteca publicada, não variável local — variável
local é só `guid`, como escreve o exportador provado do FigCraft
(coleção/variáveis sem `key`, alias e `variableSetID` só por
`guid`, página interna na sessão de camadas). Corrigido assim,
mais mode explícito por frame (`variableModeBySetMap`, campo 316) e fundo literal do tema da tela, com regressão histórica em
`tests/theme.test.mjs` (removido com a suíte antiga; volta via TDD); a reimportação conferindo painel de
variáveis e frame claro era a prova que faltava.
Terceira rodada: coleção Theme local com 13 variáveis e modes
Claro/Escuro apareceu e o frame claro tinha mode Claro e fill
`#FAFAFA`, mas o Bruno viu na tela o fundo preto — gráfico
colorido, sem cor de fundo. Causa: a captura entrega o computed
style inteiro e `fill: rgb(0,0,0)`/`stroke-width: 1px` são o
padrão de TODO elemento HTML; o emissor aplicava fill/stroke em
qualquer tag, então o fill padrão sobrescrevia o
`background-color` de body/section/div (298 fills pretos literais
opacos) e o stroke-width padrão inventava borda onde
`border-width` era 0. Correção: fill/stroke só em forma SVG
(`<svg>` raiz e `<g>` são contêineres, não pintam), fundo
transparente não vira paint, borda só com estilo e largura
reais, e casamento cor→token pelo mode da tela (no claro,
`#fafafa` é `--page`, não o `--text` do escuro). Relendo o .fig
regenerado: body claro `#fafafa` ligado em `page` sem stroke,
body escuro `#111113` ligado em `page`, `svg#grafico-svg` sem
fill. Regressão histórica em `tests/theme.test.mjs` (removido com a
suíte antiga; volta via TDD); reimportação
conferindo fundo claro/escuro na tela é a prova que falta.
As provas abaixo são
leitura/reescrita/round-trip com o nosso codec — consistência
interna, não importação fiel no Figma.

- **Leitura do real inteiro**: nosso leitor decodifica o arquivo do
  Bruno completo — 680 definições, 2.683 nós, 1.251 blobs,
  mensagem consumida até o último byte.
- **Reescrita equivalente**: decodificar o real e regravar com o
  schema dele produz arquivo que relê com os mesmos 2.683 nós,
  1.251 blobs e nomes/tipos idênticos.
- **Lab HTML**: `scons build-check` gera `export/html/briefingjs.fig` com 1.495 nós
  planos (DOCUMENT, CANVAS, SYMBOL, INSTANCE, TEXT, VARIABLE),
  gradientes e imagens embutidas, round-trip válido. A captura
  que alimenta o bundle foi conferida contra o lab servido:
  Less do playground, @media por tamanho e seletores completos
  entram; a prova .txt lista o que muda entre tamanhos.
- **Prova final feita**: o `.fig` do lab html importou no Figma
  real em 2026-12-26 (https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html), com tema legível nos dois
  modes e troca de mode recolorindo fundo, texts e cards —
  detalhe na quinta rodada abaixo.

## Limitações honestas

- Grade de pontinhos (`radial-gradient` repetido com
  `background-size` em px: hero 24px, grafo/pdf 22px) vira filho
  VECTOR sintético `background-pattern` com um círculo por ponto
  (teto de 5000 pontos por grade, passo espaçado por stride
  acima disso) e o pai fica só com o fundo sólido, sem o
  `GRADIENT_RADIAL` esticado que a grade virava; gate
  `fig.pattern` no auditor confere presença/contagem e reprova
  grade removida ou pai com gradiente esticado. O fade
  `mask-image: linear-gradient(to bottom, black, transparent 76%)`
  do hero vira `GRADIENT_LINEAR` no fill dos pontos (cor do ponto
  com alfa multiplicado pelo alfa da máscara em cada parada) e o
  gate reprova fade removido; camadas múltiplas de fundo e
  máscara fora da grade seguem sem tratamento próprio. Provado
  por teste sintético e
  mutação; reimportação no Figma real desta emissão segue
  pendente (login/equipe Vectora).
- Tracejado (`stroke-dasharray` das arestas do grafo, border
  dashed/dotted) vira `dashPattern` no nó e, no stroke-only
  que vira `fillGeometry`, a linha central é recortada nos
  intervalos do padrão antes de expandir o contorno; gate
  `fig.dash` no auditor reprova tracejado que some. Provado
  por teste sintético e mutação; reimportação no Figma real
  desta emissão segue pendente (login/equipe Vectora).
- Borda de um lado só ou diferente por lado (`border-bottom` do
  header, `border-top` do footer, aba ativa) vira faixa VECTOR
  sintética `border-<lado>` encostada na borda da caixa, sem
  stroke nos 4 lados; uniforme segue stroke do frame. Gate
  `fig.border` no auditor confere lados prometidos × emitidos;
  caixa colapsada 0×0 (painel inativo oculto) não promete faixa
  de comprimento zero — o símbolo mantém o tamanho real.
  Dashed/dotted segmenta a faixa; double/groove/ridge/inset/
  outset saem sólidos e canto entre lados de cores diferentes
  não tem miter diagonal. Provado por teste sintético e mutação;
  reimportação no Figma real desta emissão segue pendente
  (login/equipe Vectora).
- Raio por canto (`border-radius: 7px 7px 0 0` da aba do
  editor, `0 8px 8px 0` do blockquote, barra de gráfico
  `6px 6px 0 0`) sai nos `rectangle*CornerRadius` e na
  geometria `fillGeometry` por canto, com longhand
  `border-<canto>-radius` capturado e vencendo o shorthand;
  gate `fig.radius` no auditor reprova canto que arredonda ou
  achata contra o CSS; modelo do componente com rect colapsado
  0×0 promete o raio sem clamp e o gate clampa pela caixa
  emitida do símbolo (painel inativo colapsado dos dois lados
  não promete). Elíptico (`10px 20px / 5px`) sai pelo
  raio horizontal — o Figma só tem um raio por canto. Provado
  por teste sintético e mutação; reimportação no Figma real
  desta emissão segue pendente (login/equipe Vectora).
- Sem captura de navegador, tamanho/posição dos nós são estimados
  pelo conteúdo; com retângulos reais (CDP) ficam exatos.
- Instância carrega override de texto e de imagem alinhado por
  caminho estrutural (card com 1 badge não desloca os texts);
  o formato do override segue o schema real, mas ainda não foi
  provado abrindo no Figma.
- Imagem webp/avif o Figma não aceita como paint IMAGE: o builder
  converte pra PNG com o ffmpeg da máquina quando ele existe
  (`BRIEFING_FFMPEG` aponta outro binário, `nenhum` desliga); sem
  conversor, fica o alt/src. PNG/JPEG/GIF/SVG entram com bytes.
- Conteúdo que só nasce no JS (Monaco, xterm, grafo, canvas do
  jogo) continua VAZIO na captura fetch: sem navegador não há
  como inventar o que o script renderiza.
- O formato é interno e não documentado oficialmente: pode mudar
  numa atualização do Figma. O plugin continua sendo o caminho
  suportado; o `.fig` direto é atalho, não fundação. A fundação é o
  encaixe nos sistemas de build — o `.fig` é só o formato do
  artefato que essa extensão emite.

Quarta rodada: fundo claro/escuro e coleção Theme apareceram,
mas o tema renderizava invertido — título branco sobre fundo
claro e preto sobre escuro, cards brancos nos dois modes, trocar
o mode só recoloria o fundo. Causa: o modelo do componente foi
capturado na tela clara e o símbolo era emitido assumindo o tema
padrão escuro; casamento só por valor ligava `#18181b` do título
em `surface` (valor escuro) e deixava card `#ffffff`, muted e
line literais. Correção em três frentes: proveniência
`temaModelo` na detecção de componentes (bundle antigo infere
pelas cores do modelo), casamento cor→token por papel do paint
(texto/fundo/borda) + par claro/escuro — texto nunca liga em
token de fundo — e cor constante entre temas anotada do par de
capturas (fundo branco UA de textarea/input fica literal nos
dois modes). Texto com fundo próprio (botão primário) vira
FRAME de fundo + TEXT filho, senão o fundo sumia. Comparador
ganhou contraste texto×fundo do pai resolvido por mode no .fig
decodificado: texto invisível (contraste < 1,5) é divergência
de erro. Relendo o .fig regenerado do lab html: título ligado
em `text`, cards em `surface`, 549 paints ligados, contraste
sem falha, comparador sem divergência de erro. No lab tanstack
resta 1 falha fiel à captura: aba `briefing.ts` do editor com
texto `--text` sobre painel escuro constante já nasce invisível
no claro do site. Reimportação conferindo título legível nos
dois modes e troca de mode recolorindo conteúdo é a prova que
falta.

Quinta rodada, **aprovada**: reimportação no Figma real passou em
2026-12-26 — arquivo https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html nos Rascunhos da sessão do Bruno.
Conferido na tela real: título legível escuro no mode claro e
claro no escuro, cards acompanhando o mode, troca de mode do
frame recolorindo fundo + texts + cards, gráfico visível nos
dois modes e coleção Theme com modes Claro/Escuro. **Figma real
provado nesta rodada** para o lab html; o lab tanstack não foi
reimportado nesta rodada.

## `.fig` unido multipágina

Insight do Bruno em 2026-12-26: cada lab/projeto gera o seu
arquivo, mas dá pra unir todos num `.fig` só, um por página —
o plano gratuito do Figma aceita 3 páginas por arquivo, então
dois labs cabem num arquivo publicado em vez de dois
rascunhos. `mergeFigPages` (`src/emit/fig-bundle.ts`)
funde as mensagens Kiwi: cada bundle vira uma página (CANVAS)
nomeada, GUIDs remapeados pra sessão própria por página (sem
colisão), `commandsBlob` deslocado, imagens unidas e uma
página interna só pras variáveis. Coleção de variáveis: tokens
iguais (nome + valores claro/escuro) entre páginas viram
coleção única `Theme` e os paints de todas apontam pra ela;
tokens diferentes mantêm coleções separadas renomeadas
`Theme (página)`, sem conflito no painel. Passar de 3 páginas
emite mesmo assim, com aviso explícito do limite do plano
gratuito. CLI: `briefingjs merge lab-html=labs/html
lab-tanstack=labs/tanstack --output briefingjs-merged.fig`
(lê `bundle.json` da pasta ou de `export/<nome>/`).
Conferência página a página em `src/emit/merged.ts`
(`verifyMergedFig`): páginas na ordem, frames/componentes por
página, coleções sem nome repetido, GUID sem duplicata, pai
existente e contraste por mode, relendo o arquivo emitido.
Regressão histórica em `tests/fig-merged.test.mjs` (removido com a
suíte antiga; volta via TDD). Importação do arquivo
unido no Figma real (equipe Vectora) é a prova que falta nesta
rodada — até lá, **não provado**.

## Fidelidade medida (2026-12-28)

Método adotado do BuilderIO `figma-html` (MIT, © Builder.io, Inc.;
lib estudada no commit `7fece25`, clonado em
`~/workspace/repos/builderio/`): captura Chromium grava rect +
computed style por elemento e texto por text node com Range e
correção de line-height; emissão usa o medido sem reinterpretar.
Reimplementado na nossa tipagem, sem cópia cega. Correções desta
rodada: captura grava `background-clip`, `-webkit-text-fill-color`,
`text-shadow` e `transform-origin` (título com gradiente e glow);
emissão pinta o glifo com o gradiente capturado, `text-shadow` e
`filter: drop-shadow` viram `DROP_SHADOW`, fonte sai no tamanho
medido (sem encolher por estimativa de glifo nem repartir quebra
capturada), larguras padrão 390/834/1440. Divergência nomeada:
o lab html ainda diz `briefing`/`vectora-bot` onde o site real
atual diz `briefingjs`/`Vectora Bot` — lab desatualizado em relação
ao site; atualizar o lab ou aceitar a diferença é decisão do
Bruno. Fidelidade só se prova reimportando e ele julgando.

## Nome do produto (2026-12-28)

O nome é **briefingjs** em tudo: conteúdo dos labs, identificadores,
seletores, arquivos e docs. Nome antigo do produto não entra em
conteúdo novo nem volta por atualização de lab contra o site real;
onde o site divergir do nome, vale briefingjs (decisão do Bruno).

## Constância de cor do miolo e substituição nomeada (2026-12-28)

Painel do Playground substituído pelo inicializado da tela de
estado (só dark capturado) trazia o miolo sem anotação de cor
constante: texto claro da janela escura ligava no token `text`
e invertia pra escuro no Claro — 956 falhas de contraste no
comparador. Correção sem capturar tela nova: estado de um tema
só pareia com a base do outro tema (`annotateConstantColors`),
a casca na base light prova a janela escura constante e o
descendente inicializado com a cor constante do ancestral herda
a constância. No bundle html existente, contraste 956 → 0 e
comparador 965 falhas → 0. Texto/nome dentro de painel
substituído diverge da casca do DOM base por construção: com a
substituição nomeada no manifesto vira limitação nomeada no
comparador estrutural; sem o nome, a mesma divergência reprova.

Sem casca na base (React/Radix só monta o painel ativo; base
light do tanstack só tem o editor), o pareamento estado×base não
achava o painel do estado e o miolo voltava a ligar no token —
22 falhas `color-token-theme` no build-check do head `d7ed939`
(run 52401823317). A prova passa a vir de testemunha: nó da base
no mesmo contexto estrutural (tag+classes dos ancestrais e do
nó, sem id nem nome) com o mesmo valor literal já provado
constante entre os temas transfere a constância; testemunha com
o mesmo valor sem prova veta, contexto diferente não transfere,
e cor própria diferente da cadeia (prévia markdown com token)
continua trocando com o tema. Regressão vermelha→verde com
negativos em `tests/component-detection.test.mjs`; build-check
dos labs segue prova do CI após o push, não deste parágrafo.

Sobraram 5 no build-check do head `6aeb39d` (run 52405010452,
só tanstack; html passou no comparador e falhou no determinismo
do canvas do jogo): botões de zoom/centralizar do grafo e
outputs de comidas/volume do jogo. Controle com cor própria
branca dentro de pai muted quebra a cadeia de herança e não tem
testemunha de mesmo contexto na base — e o computado sozinho
não distingue literal `#fafafa` de `var(--text)` no escuro. A
prova passa a ser direta: estado sem contraparte no outro tema
vira o tema na mesma página (atributo/classe no root, depois de
screenshot e determinismo) e relê a árvore como tela de prova
fora do bundle; literal fica, token inverte, e a prova direta
veta a transferência por testemunha. Tema só por
storage/query/colorScheme não vira pós-load e virada sem efeito
na raiz descarta a prova com limitação nomeada, nunca marca
tudo constante. Regressão vermelha→verde com negativos
(prévia token inverte, testemunha vetada) em
`tests/component-detection.test.mjs`.

## Toggle de tema, datalist e altura de variante (2026-12-28)

Prova no Figma real do head `9be164f`: tema ia pro Claro e não
voltava, Graph com texto sobreposto e PDF transbordando sobre a
seção seguinte. Causas e correção: o botão de tema só tinha
set-variable-mode pra Claro — agora carrega condicional nativo
(`conditionalActions=24`) sobre o bool `theme/is-light` da coleção
Theme (Escuro=false, Claro=true): se is-light, Escuro; senão,
Claro. Mostrar o painel do grafo ligava todos os descendentes,
inclusive o `datalist` de 934 options (overlay nativo não
renderizado, altura capturada de 24844px) — datalist e options
nunca ligam. Variantes do Playground tinham alturas diferentes e
a instância nascia com a do editor, então grafo/pdf cobriam o
conteúdo abaixo — instância redimensionada pra altura da
variante mais alta, empurrando irmãos e ancestrais. Clique
nos dois sentidos segue prova no Figma real.

PDF centralizado com controle e Jogo sem corte (Bruno,
2026-12-29): a página do PDF nascia encostada à esquerda em
cima e a toolbar era um `<pre>` em 0,0 coberto pela imagem; a
meta do canvas da Cobrinha nascia no topo sobre o tabuleiro.
Causa: o colapso do reconhecido apaga a geometria interna e os
filhos sintéticos do handler nasciam sem rect, caindo no
padding do pai. Agora a captura grava a geometria medida
relativa ao corpo (`data-briefingjs-lib-page-rect`,
`-controls-rect`, `-controls-visible`) e o handler posiciona
página e pill flutuante (Anterior/Página/Próxima/Zoom, botões
em linha, cores constantes entre temas) pelo medido; sem
medição (bundle antigo), página centrada no corpo e pill
centrada embaixo com respiro de 18px, como no site. A meta do
canvas ganha rect no rodapé interno, largura contida na caixa
do tabuleiro. Regressão em `tests/pdf-canvas-layout.test.mjs`.

Wrap, não grid (Bruno, 2026-12-29): o set em grade de
auto-layout forçava a altura da linha (a do grafo) nas demais
variantes e sobrava vazio no editor. O wrap mora nas posições
calculadas (largura que cabe 2 variantes e depois quebra,
linha = máximo do par, alinhado no topo, sem sobreposição) e
cada variante nasce na própria altura, abraçando o próprio
painel; só a instância na página assume a altura da variante
mais alta, pelo transbordo acima. O set não declara
`stackMode`, como o nativo do experimento: declarar auto
layout no state group pôs as variantes em fluxo e o clique de
aba morreu com camadas esmaecidas no Figma real (2026-12-29).

Revisão da Akane sobre esse bloco: datalist detectado por regex
de nome era heurística com ponto cego compartilhado com o teste
(datalist sem id/classe escapava). Agora a tag tipada da captura
viaja com o nó fig (`sourceTag`, interno, fora do schema) e quem
decide overlay é a tag; negativo nos dois sentidos no teste
(datalist sem id não desenha, div com nome de datalist desenha).
A altura própria ganhou teto de sanidade: painel aceito até 2x a
altura do painel modelo (real: grafo 716 contra editor 448);
acima disso a variante corta no teto com limitação nomeada, sem
esticar as outras, e o teste prova as alturas exatas por
variante (editor/terminal 560, grafo 52 + 640 + 20).

A cascata da instância na altura da variante mais alta reprovava no gate `fig-decodificado`
(build-check do head `2da914f`, run 52402319681: 77 falhas no lab
html, 74 no tanstack, tudo no frame pc — instância Playground
828→1060, +232 empurrando Contato/Footer e esticando
main/body/frame, mais 9 texto/nome de painel substituído no html).
O comparador cobrava o reference puro, sem o delta intencional.
Correção no modelo, sem afrouxar tolerância: a emissão declara o
delta tipado por frame (`intentionalDeltas` no resultado e no
manifesto, como `substitutedPanels` —
`{kind: "uniform-variant-height", componentName, breakpoint,
deltaPx}`) e o comparador deriva a cascata da árvore do
reference (instância e ancestrais ganham altura; irmãos abaixo e
descendentes ganham y) conferindo contra reference+delta exato;
fora da cascata, reference puro. Sem delta, delta errado ou de
outro breakpoint/componente reprova igual, e nó antes do
Playground deslocado reprova — negativos em
`tests/compare-gates.test.mjs`, registro na emissão em
`tests/unified-emission.test.mjs`. Os 9 texto/nome eram outro
veto errado: só a variante inicial (`tab=editor`) confere contra
o modelo e ela contém todos os painéis, então o miolo substituído
do grafo/pdf mora dentro do clone `tab=editor`; a identidade da
substituição é o painel nomeado (`data-painel`), não a variante
que contém o clone conferido. Aba errada nomeada segue reprovando.
Build-check dos labs segue prova do CI após o push.

Variante é a aba, não a seção (Bruno, 2026-12-29): a variante
clonava a seção Playground inteira com os outros painéis ocultos
dentro, heading duplicado por variante e elementos extras no
topo no Figma real. Agora cada variante do component set contém
só a barra de abas (destaque e hotspot do clique) e o painel da
própria aba, em auto layout vertical, sem painel oculto nenhum;
a seção na página é frame em auto layout com o heading capturado
e a instância da aba dentro, na altura da variante mais alta
(delta tipado como acima). Painel mostrado liga os descendentes
capturados ocultos por ancestral — inclusive a prévia do
markdown — exceto overlay nativo por tag tipada. Clique
aba/tema/EN desta emissão segue prova no Figma real.

Estado composto barra/painel (issue #55, 2026-12-29): barra de
abas e painéis são component sets separados no mesmo eixo
(menor pro maior), e duas actions `SWAP_STATE` no mesmo clique
não sincronizam — Change to só vale entre variantes do mesmo
set e resolve pra instância que contém o hotspot, então a
barra trocava e o painel não (Figma real). Estado único por
variável também não trocou: `SET_VARIABLE` é recurso pago de
protótipo e a coleção de modes do eixo (`state/<eixo>`, um
mode por valor) com binding `RESOLVE_VARIANT` na propriedade
de variante seguiu morta no Starter (arquivo
`5svuxHa3j8TcLoLzijzaq2`: tema e EN trocaram, abas e arquivos
não, rótulos de variantes sobrepostos) — mode é recurso pago,
só o importado de 2 modes (tema/idioma) responde, e binding
de variante em instância aninhada é removido pelo Figma.
Quem sincroniza é o set composto do eixo (`PlaygroundState`,
`ArquivosState`): a variante de cada valor contém a instância
da barra e a do painel daquele valor, em auto layout vertical
com hug na altura e geometria do par medido (wrapper de
margem incluído), e o hotspot TEXT do rótulo, filho direto do
símbolo composto e ABSOLUTE sobre o rótulo, troca a variante
composta por `SWAP_STATE` com Smart Animate do timing do CSS
— o mecanismo já provado neste arquivo. Na página, o par
barra+painel vira uma instância do composto na mesma caixa,
heading e seção fora; barra sem painel pareado no contexto
(tablet, painel inline) segue sem troca sincronizada,
limitação nomeada. Sem coleção de modes do eixo e sem
binding de variante. Clique barra+painel juntos segue prova
no Figma real desta emissão.

Estado aninhado (Bruno, 2026-12-29): tablist dentro de painel
(editor com arquivos) tem variantes próprias. Sem `tabpanel`, o
conteúdo troca no mesmo nó: a região é o irmão da barra cujo
conteúdo difere entre seleções capturadas (diff genérico, barra
visível), heading/toolbar estáticos fora. Barra e região viram
sets separados no eixo aninhado e o composto do eixo é
instanciado dentro da variante do painel externo (símbolo
menor emitido antes do pai compor), com hotspot casando pelo
rótulo da aba e derived da instância externa alcançando o
hotspot aninhado por guidPath de vários níveis. Variante só
nasce do valor selecionado observado em tela — aba sem estado
capturado declarado não ganha variante inventada; os labs
declaram cada arquivo em `capture.states`.
