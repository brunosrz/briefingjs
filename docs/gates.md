# Gates, validação e prova

Estado: requisitos da reconstrução. Aprovação de teste local não prova interação nem fidelidade no Figma real.

## Bloqueiam a emissão

- Segredo detectado na saída, inclusive texto e binários suportados.
- Identidade duplicada, referência quebrada ou contradição no modelo essencial.
- Plano com instância, variante, dependência ou alvo inválido.
- Interação declarada funcional sem controle, action, estado ou destino necessário.
- Violação do contrato conhecido do formato ou falha de decodificação do arquivo.
- Falha estrutural em qualquer rota concreta disponível ou dados essenciais corrompidos que impeçam representá-la; não omitir a rota nem publicar um export parcial como solução.
- Falha ou timeout de etapa apresentados como execução completa.

Gate obrigatório reprovado não publica `briefingjs.fig`. O relatório identifica o gate e a execução sem expor segredos. Um arquivo de execução anterior não pode ser confundido com o resultado atual.

O `scons build-check` compila o head em um diretório temporário isolado e o fornece ao validador e à equivalência entre labs. A verificação não usa executáveis residuais de `dist/`. Sem CLI compilada na execução atual, ela falha antes de iniciar o lab.

## Permitem emissão com limitação

A emissão completa pode declarar limitações quando todas as rotas concretas disponíveis têm plano estrutural consistente e o relatório registra origem, localização, impacto e cobertura. Exemplos: rota com dados externos indisponíveis; ação de backend; interação não resolvida; timing não comprovado com troca simples; biblioteca parcialmente suportada; fonte ausente; jogo não jogável; estado dinâmico não observado.

O controle preservado visualmente não pode ser descrito como funcional quando sua ação não foi comprovada. A ausência de medição não bloqueia, por si só, uma emissão estrutural válida: o frame fica explicitamente não medido, sem alegação de fidelidade. Dados estruturais indispensáveis ausentes ou contraditórios continuam bloqueando o escopo que não pode ser representado honestamente. A validação dessa regra exige implementação e testes; uma rota estruturalmente inválida bloqueia a entrega inteira.

## Relatório por camada

Informar separadamente integridade, segurança, rotas, componentes, interações, fidelidade visual, animação e Figma real. Arquivo emitido não equivale a exportação completa.

## Provas e regressões

Teste novo vermelho antes do código. Para cada gate, mutação que o faça reprovar. Cobrir happy path, bad path, timeout e cancelamento pertinentes. Rodar suíte, typecheck strict, biome, pre-commit e builds dos labs tocados. Quando emissão mudar, comparar com gabarito renderizado, auditar equivalência HTML × TanStack e decodificar o `.fig`.

A prova final usa a emissão do head atual no Figma real. Conferir componentes, variantes, variáveis, auto layout, frames e clicar tema, idioma, abas e navegação. Avaliar animação separadamente. Declarações de provas históricas não substituem essa etapa.
