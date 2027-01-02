# Compatibilidade

A universalidade é objetivo arquitetural. A base do PR #57 removeu a implementação anterior versionada. Nenhuma stack ou biblioteca deve ser marcada como suportada de ponta a ponta sem prova no head atual.

## Matriz de capacidades

Cada integração deve informar separadamente: detecção, análise de fonte, composição, estados e interações, correlação com execução, medição, plano Figma, emissão e prova no Figma real. Instalada, importada, usada e alcançável são fatos diferentes.

| Família               | Exemplos de alvo                                                       | Estado nesta base                   |
| --------------------- | ---------------------------------------------------------------------- | ----------------------------------- |
| Linguagens e formatos | HTML, CSS, JavaScript, TypeScript, TSX e outros formatos de componente | Reconstrução pendente               |
| Frameworks            | React/TanStack, Vue, Svelte, Angular e outros                          | Reconstrução pendente               |
| Builders e runtimes   | Vite, Nitro, Next e HTML puro                                          | Reconstrução pendente               |
| Bibliotecas           | Radix, Motion, i18n, ícones e bibliotecas visuais                      | Reconstrução pendente               |
| Figma                 | Componentes, variantes, variáveis, ações e navegação                   | Reconstrução e prova real pendentes |

A lista é ilustrativa, não uma promessa de cobertura. Um handler parcial declara o que falta por ocorrência. Para stacks planejadas, consulte [stacks de teste](STACKS-DE-TESTE.md).

## Critério

Uma integração precisa de testes positivos e negativos, execução instrumentada sem alterar o build normal e rastreabilidade até o arquivo. A prova de clique e fidelidade exige Figma real. Veja [integrações](integracoes.md) e [gates](gates.md).
