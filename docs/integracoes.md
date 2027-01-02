# Integrações e instrumentação

Estado: contrato proposto. As capacidades e pontos concretos de cada versão de Nitro, Vite, framework ou biblioteca precisam ser comprovados em teste antes de serem declarados como suporte.

## Famílias

- Builder acompanha resolução de módulos, transformações e ciclo de build disponível.
- Framework interpreta definições, composição, propriedades, estado e rotas.
- Biblioteca traduz seu contrato para o modelo comum, preservando origem e limitações.
- Linguagem analisa os formatos de fonte.
- Runtime observa decisões dinâmicas e correlaciona ocorrências.
- Captura mede geometria, fontes, imagens, estilos e efeitos visuais.

As famílias são combináveis. Handler de biblioteca não importa emissor; núcleo não depende de um framework.

## Nitro e Vite

O observador inicial em `src/builders/vite-observer.ts` registra hashes do texto recebido em `transform` e relações fornecidas por `moduleParsed`, com o ambiente quando disponível. Ele não altera o código retornado pelo hook. Um teste com Vite 8 compara byte a byte os artefatos de um projeto mínimo com e sem o observador. Falhas da observação são registradas e só interrompem o build com `failOnError`.

O texto recebido em `transform` pode já ter passado por outros plugins. Seu hash identifica aquela entrada do hook, não comprova que ela seja a fonte original. `moduleParsed` é uma evidência do build observado. O teste do projeto mínimo não comprova o build completo do lab.

A correlação inicial cruza arestas da fonte e do Vite apenas quando origem, destino e tipo coincidem exatamente. Ela mantém o ambiente observado e informa módulos e arestas presentes em apenas um lado. Imports somente de tipo não são tratados como módulos executáveis. Falhas do observador impedem afirmar uma correlação completa. O teste dessa ligação usa um build Vite mínimo; aliases, módulos virtuais, SSR e projeto completo ainda precisam de prova específica.

O mesmo objeto de plugin registra um módulo Nitro que observa `build:before` e os handlers disponíveis nessa etapa. Um teste com Vite 8 e Nitro 3 executa builds mínimos com e sem o observador e confirma a rota de teste. A comparação dos artefatos normaliza somente a data de build em `nitro.json` e os `mtime` de assets em `server/index.mjs`, campos que também variam entre dois builds normais. O observador ainda não é instalado automaticamente pela CLI global, e a lista de handlers não prova todas as rotas de um framework.

As formas de plugin e módulo seguem as APIs documentadas do [Vite](https://vite.dev/guide/api-plugin) e do [Nitro](https://nitro.build/docs/modules). A compatibilidade é comprovada apenas para as versões e cenários cobertos pelos testes.

O utilitário global prepara uma execução de análise e se integra aos pontos comprovados do build. O adaptador colhe os fatos disponíveis sobre módulos, transformações, rotas e assets e os encaminha aos analisadores adequados. O hook exato depende da versão e requer experimento. Um hook final não é prova de acesso ao grafo completo nem de extração de componentes.

Fonte original, módulo transformado e DOM são evidências diferentes. O build normal e seus artefatos permanecem intactos. Falha da análise é isolada e declarada, salvo `failOnError` solicitado.

## Instrumentação isolada

A execução instrumentada liga definição → uso → ocorrência → nós renderizados sem alterar código-fonte, dependências permanentes, acessibilidade, estado, eventos ou temporização. Transformações temporárias e caches são isolados. Nenhum wrapper visual é introduzido apenas para rastrear.

Uma ocorrência pode renderizar zero, um ou vários nós. Nenhuma saída observada é diferente de correlação não resolvida. Identidade não é presumida por ordem, classe ou texto.

## Portais e hidratação

Preservar pai lógico e destino físico como relações distintas. Medir portal nas coordenadas corretas e relacioná-lo ao uso que o criou. Para SSR e hidratação, provar a cadeia entre ocorrência no servidor, HTML e ocorrência hidratada; declarar qualquer elo não resolvido.

## Segurança da observação

Não executar ações que enviem formulários, alterem dados ou acionem serviços externos sem ambiente controlado apropriado. O relatório distingue o que foi lido estaticamente do que foi observado e em qual contexto.

## Provas por adaptador

Cobrir componente com um nó, fragmento, ausência de saída, usos repetidos, portal aberto e fechado, estado montado por ação, SSR/hidratação quando aplicável, correlação ambígua e estabilidade entre execuções equivalentes. Comparar o comportamento e a saída do build normal antes e depois. A presença de um handler não prova integração.
