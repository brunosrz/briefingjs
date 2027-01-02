# Auditoria e estado

A base do PR #57 removeu `src/` e `tests/` versionados. Não há aqui evidência de que a reconstrução já emite um `.fig` funcional. Saídas em `export/` são artefatos históricos ou gerados, não fonte de implementação.

## Separação das evidências

1. Análise do código comprova definições, usos e relações para os casos cobertos.
2. Execução instrumentada comprova ocorrências e ações observadas em seus contextos.
3. Chromium fornece medidas e gabarito visual.
4. Decodificação verifica o que foi gravado no arquivo emitido.
5. Figma real verifica importação, seleção, clique, layout e animação.

Nenhuma camada substitui a seguinte. Em particular, equivalência HTML × TanStack prova igualdade semântica dos cenários comparados, não fidelidade ao site original.

## Gates e mutações

Os gates obrigatórios e as limitações aceitas estão em [gates](gates.md). Cada gate novo exige mutação que o faça reprovar. Comparador identifica divergências por identidade compartilhada e lê o artefato gerado. Tolerância não deve ser afrouxada para esconder defeito.

## Segurança e memória

Varrer texto e binários emitidos, incluindo formatos e streams suportados. Não registrar segredos no relatório. Escrita de bundle e grafo deve ser incremental, sem retenção duplicada de strings gigantes, preservando semântica de serialização e erros nomeados.

## Referência e Figma

A referência é o site real renderizado e o baseline de concorrente já congelado, quando disponível e identificável. Não refazer uma tentativa falha de concorrente sem decisão do Bruno. A emissão atual só é considerada provada após importação e interação no Figma real. [Estudos históricos do formato](FIG.md) registram evidências de outras emissões.
