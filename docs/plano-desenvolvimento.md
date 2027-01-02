# Plano de desenvolvimento da reconstrução

Este documento organiza as decisões da reconstrução e liga as issues aos contratos especializados. É plano, não prova de implementação. Estado observado na revisão do Codex: #57 → #58 → #60, topo `e908e2fc`; conferir o head e os checks antes de cada bloco. O `build` atual analisa a fonte e bloqueia plano inválido; mesmo com plano estrutural aceito, a emissão Figma não está implementada. O `inspect` e os observadores iniciais exercitam partes do grafo, não uma exportação completa.

## Direção e precedência

O briefingjs é um pacote global, externo ao projeto analisado. Integra o build e os contratos de framework e bibliotecas, preserva o build normal e produz saída adicional. O código e o build fundamentam a estrutura; Chromium é medição e confronto opcionais. Nenhuma extensão de navegador define a arquitetura. Figma → código é direção futura, com critérios e provas próprios.

As decisões posteriores do Bruno prevalecem sobre instruções antigas, inclusive instruções históricas em issues e `AGENTS.md`. O produto usa uma página Figma por rota concreta disponível, cada uma com frames de 390, 834 e 1440, componentes e instâncias. Tema, idioma e estados não criam páginas nem frames extras. Componentes pertencem ao sistema do projeto, não a uma rota proprietária; as páginas usam instâncias. A vinculação entre páginas e o comportamento das instâncias no arquivo emitido precisam de prova no Figma real, como critério de aceitação da implementação, não como decisão de produto pendente.

[Arquitetura](arquitetura.md), [parser](parser.md), [integrações](integracoes.md), [Figma](figma-plano.md), [gates](gates.md) e [sessão](plano-parser-sessao.md) detalham os contratos. `FIG.md`, documentos de concorrentes, stacks e provas antigas são históricos; resultados de heads anteriores não comprovam o novo. A [issue #4](https://github.com/brunosrz/briefingjs/issues/4) é o épico, [#55](https://github.com/brunosrz/briefingjs/issues/55) trata composição e layout, e [#64](https://github.com/brunosrz/briefingjs/issues/64) trata parser, sessão e fluxo natural.

## Cascata, responsividade e usos

A cascata preserva a cadeia rastreável **base → componente composto → uso na página**. Bases visuais do projeto ou de bibliotecas usadas, inclusive primitivas reconhecidas, são exportadas como definições editáveis. O parser distingue composição, extensão e aplicação de classes conforme os fatos do código, sem presumir que toda classe ou elemento HTML seja uma definição de componente.

Tipografia e cores também integram o sistema: preservar famílias, pesos, tokens, valores e vínculos como recursos editáveis e reutilizáveis, por estilos, variáveis ou propriedades adequados. Não transformar automaticamente cada recurso de tipografia ou cor em componente visual.

Cada componente nasce com definições mobile, tablet e wide, e cada página tem seus próprios três frames. Elementos próprios da página, inclusive texto, botão ou imagem que não sejam componentes, também conservam comportamento e conteúdo responsivos. As larguras de referência dos frames são 390, 834 e 1440; regras e breakpoints reais do projeto têm proveniência e não são inventados.

Cada uso conserva propriedades, conteúdo e estilos aplicados na composição e no contexto final, incluindo CSS e utilitários como Tailwind, imagens e textos. O modelo registra a origem e o efeito por breakpoint. A emissão traduz cada modificação para override, propriedade, variável ou variante do Figma quando o mecanismo for comprovado; a limitação é declarada se a representação editável fiel não for suportada. Não presumir que toda alteração CSS seja override nativo.

Estados e ramificações do mesmo componente pertencem ao mesmo conjunto de variantes, com múltiplas propriedades. Exemplo: workbench com tamanho, seleção, aberto/fechado e subestado da Git workbench (mudanças, histórico, comparações, issues e pull requests), representando combinações comprovadas e transições reais. Seus componentes menores seguem instanciados. Tema e idioma usam variáveis e modos; estado, tema e idioma não duplicam páginas ou frames.

A prova da emissão deve verificar bases, herança/composição, modificações por uso e breakpoint, conjuntos de variantes e vínculos das instâncias entre páginas; editar a definição e exercitar interações no Figma real. Isso comprova a implementação, não reabre o conceito aprovado.

## Etapas e critérios

As etapas indicam dependências, não permissão para pular testes nem compromisso de dividir em PRs. Trabalho segue a stack existente e o PR dono do escopo.

1. **Fundação e instalação.** CLI, configuração e instalação global executável fora do repositório; resolução recursiva de dependências e instalação segura em caso de falha. Detectar linguagem, builder, framework e libs por evidência; separar instalado, importado e usado. Prova: fixture isolada, erros e versões de dependências; sem dados sensíveis em config.
2. **Fonte e resolução.** Analisar linguagens e formatos, grafo de módulos, imports estáticos/dinâmicos e resolução real do builder, com origem, contexto, cobertura e fronteiras externas. Prova: aliases, ciclos, módulos virtuais, SSR e formatos não suportados declarados; sem transformar ausência de evidência em ausência de código.
3. **Modelo autoritativo.** Definições, usos, propriedades, estados, ações, rotas, tokens e ativos têm identidades tipadas, relações e proveniência. Separar definição → uso → ocorrência → plano → nó Figma. Prova: duplicação, ambiguidades e referências inválidas reprovadas; persistência incremental e memória limitada.
4. **Rotas, composição e interações.** Inventariar rotas concretas disponíveis e padrões dinâmicos; declarar dados externos e parâmetros indisponíveis. Ler composição e primitivos do código, depois relações de evento, estado, tema, idioma e navegação por análise e adaptadores. Uma ocorrência observada comprova só o contexto executado. Prova: componentes aninhados, JSX/fragmentos, portais, ausência de DOM, handlers indiretos e efeitos não resolvidos sem heurística de rótulo apresentada como fato.
5. **Estilos e comportamento.** Preservar identidade de tokens, CSS e utilitários, fontes, assets, estados e animações com origem. Variantes, timing, modo e ações só são afirmados com evidência. Cor igual não prova que tokens distintos são o mesmo; sem timing, ação conhecida pode ser simples e a animação fica limitada. Prova: conflito e ambiguidade de tokens, tradução, estados e timing ausente.
6. **Plano e emissão por fonte.** Componentes do menor para o maior, variantes e instâncias antes dos frames; variáveis/modes ligadas, navegação por rota e um único caminho de emissão. Dados de runtime ausentes geram placeholders rastreáveis. Plano coerente pode produzir saída não medida sem navegador ou backend; não prometer aparência ou funcionalidade não provada. Prova: gates negativos, decodificação e mapa reversível para o nó emitido.
7. **Integração e observação.** Encaixar nos hooks comprovados do builder, sem dependência permanente nem alteração do build normal. A instrumentação temporária relaciona componentes a zero, um ou vários nós, preservando pai lógico, portais e hidratação. O projeto usa seu servidor, proxy e sessão autorizada; login em outro contexto não garante sessão compartilhada. Prova: saídas e comportamento normais, falhas isoladas, SSR, portais, tempo limite e encerramento apenas dos processos próprios.
8. **Medição e reconciliação.** Chromium mede geometria, fontes, conteúdo renderizado e efeitos no fluxo natural. Associar rota/estado/ocorrência com proveniência; não trocar o modelo estrutural por DOM achatado. A ausência de medição é limitação, salvo integridade estrutural ou segurança comprometida. Screenshots sensíveis só são disponibilizadas após tratamento seguro. Prova: Vectora com e sem backend, sessão e navegador, sem login disfarçado.
9. **Comparação e segurança.** Comparar arquivo emitido com modelo e gabarito independente; testar cada gate com mutação. Varrer os formatos e fluxos efetivamente suportados, preservar privacidade, limites de memória e determinismo, declarar cobertura e falhas. Equivalência entre labs é semântica, não prova de fidelidade.
10. **Compatibilidade e prova real.** Medir cobertura por linguagem, builder, framework e lib, discriminando análise, medição, emissão e prova real; placeholder não é suporte. Testar HTML e TanStack e ampliar a outras stacks por adaptadores e evidência. Importar o `.fig` do head no Figma real, clicar navegação, tema, idioma e estados, comparar layout e avaliar animação separadamente. Relatar o que não foi provado.

## Questões que ainda precisam de prova ou decisão

- A entrega completa exige todas as rotas concretas disponíveis: falha estrutural em uma delas bloqueia a emissão, identifica a causa e exige correção. Não oferecer export parcial como solução; falta de medição, isoladamente, é limitação declarada de uma rota estruturalmente válida.
- Estratégia de disponibilização do navegador e versões suportadas por adaptador. Descoberta automática não equivale a suporte universal.
- Contratos de versão/migração do modelo e do manifesto; identidade estável entre revisões quando declarações mudam de posição.
- Limites de representação de ações de backend, animações e combinações de estados no Figma; registrar o que exige intervenção humana, sem prometer execução de serviços no protótipo.
- Política de publicação e retenção de capturas autenticadas, incluindo dados pessoais que uma varredura de segredos não detecte.

Estas questões não autorizam preencher lacunas por suposição. Registrar experimentos, alternativas, impacto e decisão antes de declarar o respectivo contrato fechado.
