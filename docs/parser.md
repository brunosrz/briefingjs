# Parser e modelo do projeto

Estado: desenho para reconstrução. O PR #57 removeu a implementação anterior versionada. Nenhuma capacidade abaixo é considerada provada até existir código e teste no head atual.

## Primeiro bloco implementado

O grafo de composição valida referências, duplicatas e ciclos e ordena dependências. O analisador de fonte lê sintaxe JavaScript/TypeScript, identifica imports, exports e reexports com aliases e origem, declarações ambientais, importações somente de tipo, efeitos colaterais, imports dinâmicos literais ou não resolvidos e marcação JSX como nós relacionados de elementos, fragmentos, textos, atributos e expressões, com identidades e posições de origem. Preserva o contexto de condicionais sem escolher um ramo. Isso ainda não resolve quais marcações correspondem a componentes nem avalia expressões.

O analisador também registra declarações, expressões de função, arrows e métodos, associando cada marcação JSX ao escopo léxico de função mais próximo quando reconhecido. Essa associação é sintática e não prova propriedade de componente ou comportamento em execução.

Referências de tipo como `typeof import("mathjs")` são registradas separadamente de imports dinâmicos executáveis. Há regressão com o arquivo do terminal do lab TanStack. A integração da resolução ao grafo de uso permanece pendente.

Um resolvedor inicial consulta a configuração TypeScript, identifica o arquivo e o motor usados e retorna destinos ausentes como não resolvidos. O grafo de fontes o usa para ligar imports, reexports e dependências dinâmicas ou de tipo. Ciclos entre módulos não apagam referências. Dependências externas e formatos não analisados ficam como limitações. O grafo recebe serviços tipados para aceitar evidências de builder sem tratá-las como resolução TypeScript.

A CLI em reconstrução oferece `inspect [projeto] [--entry <arquivo>]` para exercitar esse grafo sem escrever no projeto. Sem entrada explícita, procura primeiro scripts de módulo no HTML padrão de um projeto que declara Vite; se não houver esse contrato, procura no conjunto de fontes do `tsconfig.json` um roteador TanStack exportado, associado por imports à fábrica e à árvore de rotas. O HTML é interpretado como candidato com `VITE_ENTRY_NOT_CONFIRMED`: configuração alternativa do Vite ainda precisa ser observada no build. Scripts remotos, inline, clássicos ou ambíguos são limitações nomeadas. Um candidato é evidência de fonte e recebe a limitação `ROUTER_ENTRY_NOT_CONFIRMED`; zero candidatos exige entrada manual e múltiplos candidatos falham com ambiguidade. Isso não prova a entrada real do builder nem detecta outros frameworks. O resultado é parcial e declara que o builder não foi observado. O comando `build` usa a mesma análise de fonte e valida o plano de rotas quando disponível. Plano inválido retorna diagnósticos sem emitir; para um plano aceito, a emissão ainda falha com `FIG_EMISSION_NOT_IMPLEMENTED`. HTML puro retorna `HTML_EMISSION_NOT_IMPLEMENTED`. Nenhum desses caminhos gera Figma. O instalador compila em diretório limpo, percorre dependências de runtime recursivamente e prepara a instalação antes de substituir a anterior. Os testes cobrem dependência ausente, transitivas e versões distintas; uma instalação em prefixo temporário executou a CLI fora do repositório. Essa prova não implica emissão Figma.

Com `--observe-vite-build`, o `inspect` executa explicitamente o Vite instalado pelo projeto, carrega sua configuração e correlaciona os módulos observados com o grafo de fontes. Isso realiza o build Vite e pode substituir os arquivos normais de saída configurados pelo projeto. Se alguma fonte analisada mudar entre a leitura e o fim do build, a correlação é reprovada com `SOURCE_CHANGED_DURING_BUILD`. Mesmo sem mudança detectada, IDs correspondentes não provam que todo o conteúdo transformado corresponde exatamente à análise estática. Etapas adicionais do script de pacote e runtime equivalente ao script continuam não comprovados. Por padrão, falha do observador é informada sem interromper o build; `--fail-on-error` solicita a interrupção. Nenhuma dessas opções emite Figma.

Projetos JavaScript podem declarar `jsconfig.json`; ele é usado quando não existe `tsconfig.json`. Se nenhum dos dois existir e houver entrada de fonte explícita ou identificada no HTML do Vite, a resolução usa opções inferidas e declara `SOURCE_RESOLUTION_INFERRED`. Essa resolução não inventa aliases e não substitui a resolução real dos plugins do builder.

Há teste com a rota real do lab TanStack e com aliases em fixture. A resolução TypeScript não prova a resolução do builder, que pode aplicar plugins e regras próprias. A identidade de componentes é resolvida nos casos descritos abaixo, mas isso não substitui a integração com Vite ou Nitro.

As identidades atuais usam arquivo, símbolo e posição na fonte. Elas são determinísticas para a mesma fonte, mas ainda não preservam identidade quando uma edição desloca a declaração. A correlação entre revisões permanece pendente.

O TypeScript 7 da base não fornece a API tradicional de parser na entrada principal. Este bloco usa a API TypeScript 5 por meio de `typescript-ast` como dependência de execução, sem trocar o compilador de typecheck.

O `inspect` também analisa declarações `createFileRoute` alcançáveis quando a função é importada de `@tanstack/react-router`. Registra o identificador declarado, parâmetros, referência ou expressão de componente e presença dos hooks `beforeLoad` e `loader`, com origem; opções ou identificadores dinâmicos ficam como limitações. O identificador é evidência de fonte, não URL final comprovada. Quando o grafo alcança o manifesto de tipos gerado pelo TanStack, o `inspect` associa o caminho declarado pelo manifesto à fonte usando identificador e aresta de importação; divergências ou duplicidades ficam como limitações. Na inspeção do `src/router.tsx` do Vectora, sete declarações tiveram caminhos associados entre 403 módulos; parâmetros de sessão e compartilhamento não foram enumerados. O manifesto estático não prova o build executado. A descoberta da entrada efetiva do builder, autenticação e emissão permanecem pendentes.

Quando não encontra contrato Vite nem roteador TanStack candidato, o `inspect` pode ler `index.html` como candidato de fonte HTML, mesmo sem `tsconfig.json`. A análise registra elementos, atributos, textos decodificados, posições e erros de parse; nós implícitos não recebem posição inventada e conteúdo de `template` é marcado como inerte. Ela acompanha folhas CSS locais referenciadas por `link` e seus imports, preservando o endereço original e sem avaliar a cascata. Também analisa scripts inline e arquivos locais, seguindo imports relativos de fontes; scripts inline usam arquivo virtual e posição do conteúdo no HTML, pois as posições internas são relativas ao trecho. Scripts não são executados e a rede não é acessada; import maps, escopo compartilhado de scripts clássicos, comportamento, URLs externas, estilos inline e referências fora da raiz permanecem limitações explícitas. Um `<base>` impede resolver links por suposição. No lab HTML atual, a leitura local reconheceu 1.486 nós e duas folhas CSS locais; bibliotecas que atravessam symlinks para fora da raiz permanecem não analisadas. Isso não prova rotas, fidelidade ou exportação.

O `inspect` liga uma referência explícita `component` da rota a uma função local ou importada/reexportada, acompanhando as arestas do grafo. Quando reconhece JSX diretamente retornado, registra suas raízes e a posição da função; identificadores aninhados, opções espalhadas, retornos por variável e chamadas opacas não são assumidos como conteúdo. Em uma análise estática do Vectora, as sete declarações alcançadas tinham funções e raízes candidatas. Isso não resolve os ramos, dados de execução nem a hierarquia inteira de componentes.

A análise reconhece também declarações `createRootRoute` e `createRootRouteWithContext` como layouts, sem criá-las como rotas adicionais. O manifesto estático associa pais aos arquivos por imports, inclusive aliases gerados por `.update()`. No Vectora, as sete rotas observadas apontam para o layout raiz, que declara `beforeLoad`. Isso prova apenas a declaração e a relação estática; não classifica todas as rotas como protegidas nem interpreta o guard ou prova sua execução.

A composição alcançável das raízes de rota e layout percorre usos JSX e resolve funções por bindings, imports e reexports, ordenando-as pelo grafo de componentes. Referências externas, bindings opacos e ciclos são limitações; a ordem fica indisponível se o grafo contém ciclo. Parâmetros e declarações locais opacas impedem associar um import sombreado. Chamadas de `memo` e `forwardRef` importadas de React preservam separadamente a identidade declarada e a função renderizadora; usos da mesma função sob componentes distintos mantêm identidades próprias. Na análise do Vectora foram encontradas 220 definições, 577 usos e 473 limitações, incluindo recursão real em `DirNode`. A análise também rastreia aliases locais e reexports até símbolos de bibliotecas externas; por exemplo, `Sheet` até `Root` de `@radix-ui/react-dialog`. No Vectora, 430 usos externos foram identificados e continuam declarados como tradução não implementada; 41 referências ainda não foram resolvidas, além de uma função sem JSX direto e o ciclo. Esses números descrevem o analisador parcial, não cobertura completa de componentes ou prova de Figma.

O `inspect` apresenta um plano **estrutural** para as rotas TanStack reconhecidas: os layouts e componentes mantêm suas identidades de origem, cada rota concreta prevê frames mobile, tablet e wide ainda não medidos, e padrões dinâmicos ficam declarados. O plano é reprovado por inteiro se uma rota concreta ou sua composição estiver estruturalmente inválida; componentes ou usos inventados e omitidos também são rejeitados. O `build` usa esse gate e não emite quando ele falha; isso ainda não comprova variantes, bindings, aparência ou funcionamento no Figma. Bibliotecas não traduzidas continuam bloqueando esse plano em vez de desaparecerem silenciosamente.

O plano vincula cada layout TanStack à rota filha apenas quando encontra um `Outlet` único, diretamente alcançável no JSX e identificado pela importação do roteador. Ele preserva a origem do ponto de encaixe e bloqueia ausência, duplicidade e posicionamento condicionado ou por componente não analisado. Essa regra é conservadora: provedores, renderização indireta e estados de rota ainda precisam de análise própria, e a existência sintática não prova a execução do roteador.

Quando esse plano passa, o `inspect` materializa também `sourceDocument`: cada definição traz raízes e nós JSX com atributos, textos, contexto e referências aos usos concretos, na ordem do grafo do menor para o maior. Uma inconsistência entre usos e nós bloqueia o documento inteiro. Isso preserva evidências sintáticas para uma futura emissão; não resolve expressões, aplica CSS, avalia estados ou garante um documento Figma válido. O `build` consome essa validação, mas a tradução da representação para Figma ainda não está implementada.

O `sourceComponentInventory` conserva as árvores sintáticas mesmo quando há um ciclo, registrando a chamada recursiva como referência finita à definição existente, sem expandi-la. Componentes sem JSX reconhecido aparecem como não resolvidos, sem conteúdo inventado. O grafo distingue os membros e usos de cada ciclo dos componentes apenas bloqueados por ele; não oferece ordem de emissão para um ciclo. No Vectora, o inventário encontrou 220 definições, uma sem JSX reconhecido e um ciclo: `DirNode` usa a si próprio ao construir uma lista de diretórios. Essa evidência não comprova uma expansão finita nem libera o gate do documento ou do Figma; dados e profundidade dependem do runtime.

Para referências externas de `lucide-react`, o `inspect` tenta ler a entrada `module` do pacote instalado e seus reexports explícitos; um adaptador extrai nós e atributos vetoriais literais sem executar a biblioteca, preservando os usos e a origem. Caminhos que escapam da raiz física do pacote são rejeitados. Os aliases da mesma declaração são reunidos em uma definição e os usos são ligados aos proprietários no grafo; referências inventadas e proprietários ausentes são rejeitados. Esse grafo é um inventário de biblioteca, não um plano de emissão. A entrada efetiva do builder, props, estilos e emissão vetorial ainda não foram comprovados, e o gate de biblioteca não traduzida permanece ativo. No frontend local do Vectora, foram lidos 91 exports, reunidos em 88 definições de ícones, em 312 usos; o grafo combinado reprova devido ao ciclo de composição existente.

Usos como `motion.div` preservam a biblioteca, o símbolo importado e o caminho do membro como evidência de fonte. Isso não prova a implementação do membro nem sua tradução para o Figma. Na inspeção estática posterior do Vectora, dez usos de membros Motion foram classificados como referências externas; restaram 31 referências não resolvidas e as bibliotecas continuam sem tradução.

## Entrada e descoberta

A descoberta identifica projeto, linguagem, framework, builder, bibliotecas, rotas, tema e idioma por evidências tipadas. Dependência instalada, importada, usada e alcançável por rota são fatos distintos. Pasta ou nome isolado não prova identidade nem uso.

O grafo de módulos preserva fontes, imports, exports, aliases resolvidos e origem dos dados. Analisadores de linguagem leem os formatos; adaptadores de framework e biblioteca interpretam seus contratos. Nitro não é sinônimo de React, e uma biblioteca não pertence a um builder específico.

## Identidades

- Definição identifica o componente declarado e sua origem.
- Uso identifica a composição e as propriedades aplicadas em um local.
- Ocorrência identifica o resultado em rota, estado e contexto de execução.
- Nó emitido identifica o resultado no arquivo Figma.

A ligação definição → uso → ocorrência → plano → nó deve ser rastreável nos dois sentidos. A mesma definição pode ter vários usos e cada uso várias ocorrências. Identidades são tipadas e estáveis quando a estabilidade for comprovada. Uma associação ambígua não vira fato por semelhança de classe, texto ou posição.

## Composição

Cada primitivo visual utilizado é preservado como definição própria. O grafo registra dependências e usos para gerar componentes do menor para o maior. Estados montados somente após uma ação são vinculados à mesma identidade; uma casca não inicializada não substitui conteúdo observado mais completo.

O modelo rastreia base visual → componentes compostos → usos concretos, inclusive propriedades, conteúdo e modificações CSS/Tailwind em cada breakpoint, preservando a origem de cada valor. Componentes têm definições mobile, tablet e wide; páginas também têm seus frames, e elementos que não são componentes podem mudar por breakpoint. Fontes, pesos e cores são recursos editáveis com vínculos; não se presume que todo recurso ou nó HTML seja componente.

Componentes que retornam fragmentos, nenhum nó, vários irmãos ou portais não devem receber um wrapper artificial no site. A ausência observada em um estado é distinta de uma saída cuja correlação não foi resolvida.

## Interações

O parser descobre controle, evento, handler, chamadas, estado ou destino afetado e consumidores. Tema, idioma, abas, menus, diálogos e navegação seguem o mesmo contrato. Nome, rótulo e ícone podem ser pistas, mas não provam a ação.

Implementação inicial: a análise de JavaScript/TypeScript registra candidatos sintáticos de props JSX `on…` e chamadas `.addEventListener`, com origem do controle ou receptor, evento, handler e opções. O resolvedor liga handlers locais, importados ou inline à função correspondente quando há evidência; parâmetros sombreados, expressões dinâmicas e referências externas não viram funções inventadas. Ele associa chamadas e atribuições diretamente no corpo do handler, com posições e contexto condicional, sem atribuir a ele callbacks aninhados ou presumir que executaram. Em HTML, o mesmo processamento inclui scripts inline com origem virtual mapeada ao trecho. Para `useState` comprovado por import do React, identifica o par de estado e setter e liga chamadas diretas ao handler, respeitando sombreamento; expressões de valor permanecem sem avaliação. Chamadas indiretas, consumidores, efeitos e execução não estão resolvidos (`REACT_STATE_EFFECTS_UNRESOLVED`). Ainda não liga seletores ao nó HTML nem comprova tema, idioma ou navegação; portanto, os candidatos não são protótipos comprovados. Na inspeção estática do Vectora foram encontrados 1.440 candidatos, dos quais 1.034 tinham função local ou inline resolvida; isso não prova que sejam interações efetivas no runtime.

O modelo registra origem, gatilho, efeito, alvo, evidência, cobertura, tradução planejada e limitação. Código dinâmico pode exigir observação em execução. Uma observação prova apenas o contexto exercitado.

## Rotas

Exportar todas as rotas concretas disponíveis ao build. O padrão dinâmico e as rotas que dependem de dados externos indisponíveis são declarados no relatório. Links para destinos não resolvidos não são marcados como funcionais.

## Estilos, tema e animações

O grafo acompanha folhas CSS alcançadas por imports relativos exatos e `@import` local. O parser registra declarações, seletores, condições de at-rule, valores e nomes em `var()` com posições; não deduz o resultado da cascata, nem vincula variáveis Figma. Resoluções relativas são evidência de fonte e continuam sujeitas à confirmação do builder. No Vectora, a análise alcançou `src/styles.css` e o CSS do Kanban; dependências externas como Tailwind e CSS do xterm seguem sem tradução.

Analisar regras, tokens, modos, fontes, assets, declarações de animação e vínculos ao código. O tempo de animação não é inventado. CSS e valores medidos mantêm suas proveniências distintas.

## Tipagem e armazenamento

Tipos por domínio em `src/vtypes/`, IDs branded, uniões discriminadas e fronteiras que validam dados externos. O modelo é uma representação lógica única, não necessariamente um arquivo ou objeto gigante. A organização persistida e o contrato de streaming devem evitar retenção de JSON duplicado e preservar a semântica de serialização.

[Integrações e instrumentação](integracoes.md) · [Plano Figma](figma-plano.md) · [Gates](gates.md)
