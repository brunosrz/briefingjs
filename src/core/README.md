# Modelo compartilhado

`style-token-index.ts` agrupa as declarações de propriedades customizadas por nome e registra as referências `var()` encontradas nos CSS alcançados pelo grafo. Cada declaração mantém origem e contexto, e cada referência mantém sua posição na lista de referências da declaração. Nomes CSS são sensíveis a maiúsculas; declarações com o mesmo valor não são fundidas.

O índice representa somente sintaxe. Ele não determina qual declaração vence a cascata, não interpreta fallback ou condições como ativos e não vincula valores ou variáveis no Figma. `not-in-source-index` significa apenas que o nome não foi declarado nos arquivos alcançados; folhas externas, CSS dinâmico ou outros mecanismos ainda podem declará-lo. `scope-unresolved` mantém explícita a necessidade de resolver o contexto antes de associar uma cor a um token.
