# Bibliotecas

Os adaptadores preservam evidência do código das bibliotecas, sem depender do emissor ou executar os pacotes. `lucide-source.ts` lê reexports explícitos e dados vetoriais literais de uma versão reconhecida de `lucide-react`; `lucide-package.ts` localiza o pacote a partir do módulo que o usa, lê a entrada `module` como candidata e impede que referências saiam da raiz física do pacote. Uma versão ou construção diferente permanece com limitação nomeada.

O inventário de componentes vincula cada referência externa ao nó JSX de origem, preservando atributos e hierarquia sintática. A ligação é conferida contra a resolução de imports e rejeita referências ausentes, duplicadas ou divergentes. Isso conserva evidência de usos como `asChild` e portais, mas não determina seu comportamento em execução nem implementa a emissão da biblioteca.

O adaptador Radix localiza o pacote instalado a partir do arquivo de uso, lê sua entrada `module` como candidata e segue exportações diretas até declarações locais. Aliases da mesma declaração compartilham identidade no grafo de inventário, junto às definições Lucide; ciclos são preservados sem declarar uma ordem válida de emissão. O código do pacote não é executado, reexports não resolvidos permanecem explícitos e entradas fora da raiz física do pacote são recusadas. A análise ainda não prova a seleção da entrada pelo builder, nem descreve comportamento, estados ou representação das primitivas no Figma; o gate de biblioteca continua fechado.

A geometria extraída não prova qual entrada o builder selecionou, nem que props e estilos foram aplicados, nem que o ícone foi emitido como vetor no Figma. O gate de biblioteca não suportada continua ativo até a integração completa e sua prova.

`lucide-components.ts` associa cada ocorrência externa ao proprietário identificado no projeto e agrupa aliases que apontam à mesma declaração do pacote em uma única definição. O grafo combinado valida identidades, referências e ciclos, mas é somente inventário de biblioteca: a validação topológica não substitui a tradução visual e não remove as limitações do plano de emissão.
