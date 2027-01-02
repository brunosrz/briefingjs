# Arquitetura proposta

Este documento descreve o desenho aprovado na conversa de refatoração. O PR #57 removeu `src/` e `tests/` versionados; a estrutura abaixo é um desenho: partes do parser, grafo e observadores já existem, mas sua presença não prova o pipeline completo. O estado e a ordem das etapas estão no [plano de desenvolvimento](plano-desenvolvimento.md).

## Princípios

- Código e integração com framework, builder e bibliotecas são a origem primária da estrutura e do comportamento.
- Chromium é secundário. Mede a execução, confirma efeitos e fornece gabarito visual. Não inventa a árvore de componentes.
- O utilitário é global e externo ao projeto analisado. A análise não acrescenta dependência permanente nem altera o build normal.
- Um modelo de projeto com identidades e proveniência é compartilhado por parser, plano, emissão e comparação.
- Cada primitivo visual usado vira componente Figma. Componentes maiores e frames usam instâncias.
- O plano é validado antes da emissão. Gate obrigatório reprovado não publica `briefingjs.fig`.
- A arquitetura suporta famílias de integração combináveis, com limitações por capacidade e evidência.

## Pipeline

```text
detectar stack → integrar builder → analisar código → modelar
→ planejar componentes, variáveis, ações e rotas
→ observar e medir opcionalmente, reconciliar → validar
→ emitir .fig → decodificar e comparar → provar no Figma real
```

Cada etapa publica fatos com origem, contexto, cobertura e limitações. Uma observação dinâmica prova o contexto executado. Não prova todos os estados possíveis.

## Estrutura proposta

```text
src/
  cli/                  comandos e orquestração
  detect/               descoberta do projeto e seleção de integrações
  builders/             integração com motores, inclusive Nitro e Vite
  frameworks/           interpretação de componentes e rotas por framework
  libs/                 contratos e handlers por biblioteca
  parser/               linguagens, módulos, componentes, estilos e interações
  core/                 modelo, identidades, proveniência e plano
  runtime/              instrumentação e correlação com a execução
  capture/              medição visual e assets no navegador
  emit/                 único caminho de emissão Figma
  compare/              comparação e gates sobre artefatos gerados
  vtypes/               contratos de domínio compartilhados
tests/                  testes novos por contrato e integração
```

Os diretórios respeitam os contratos de `AGENTS.md`. A divisão interna pode ser ajustada durante a implementação sem criar um segundo modelo ou emissor. `core/` não importa `emit/`. Handler de biblioteca não conhece o emissor. Comparador lê o arquivo gerado.

## Modelo compartilhado

O modelo liga projeto, módulos, definições, usos, estados, ações, rotas e ocorrências renderizadas. Uma definição pode ter vários usos; cada uso pode gerar várias ocorrências em estados e viewports diferentes. Veja [parser](parser.md).

## Integração Nitro e universalidade

O adaptador Nitro coopera com os adaptadores de builder, framework e biblioteca. Os pontos exatos de integração devem ser comprovados para a versão usada, sem presumir que um hook entregue todos os dados. A análise preserva fonte original, módulos transformados e medições como evidências distintas. Veja [integrações](integracoes.md).

## Figma e gates

Componentes são gerados em ordem de dependência. Tema e idioma usam variáveis e modos. Ações ligam controles aos efeitos. Cada rota tem uma página com componentes e três frames, montados com instâncias. Veja [plano Figma](figma-plano.md) e [gates](gates.md).

A organização de uma definição compartilhada entre páginas de rotas ainda precisa de prova no Figma. O contrato é identidade única e instâncias corretas, sem duplicação de símbolos.
