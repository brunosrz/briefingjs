# Plano de geração Figma

Estado: desenho aprovado, ainda sem prova na reconstrução baseada no PR #57.

Na reconstrução atual, `briefingjs inspect-fig arquivo.fig` inspeciona o envelope ZIP/`fig-kiwi`, verifica o CRC de `canvas.fig`, lê definições e IDs do schema Kiwi e percorre a mensagem para contar registros e tipos, com limites de recursos. Zstandard é aceito no subconjunto descrito em [emissão e inspeção](../src/emit/README.md); ainda falta prova com arquivo Zstandard salvo pelo Figma. A semântica do schema, o conteúdo completo da mensagem e as demais entradas do ZIP ainda não são validados. O codec não emite um projeto; a prova no Figma real segue pendente.

## Componentes e instâncias

O plano percorre o grafo de composição em ordem de dependência. Cada primitivo visual utilizado recebe componente individual. Componentes maiores usam instâncias dos menores e os frames usam instâncias dos componentes. Definição, uso, propriedade aplicada e ocorrência mantêm identidades próprias.

Cada componente tem definições mobile, tablet e wide; usos preservam conteúdo e modificações por contexto e breakpoint. Componentes base reconhecidos são exportados como definições; fontes, pesos e cores preservam recursos e vínculos editáveis sem exigir que cada recurso vire componente. Modificações podem ser expressas por propriedade, variante, variável ou override quando o mecanismo for comprovado, com limitação explícita onde não for.

Um conjunto de variantes pode conter múltiplas propriedades e ramificações de estado do mesmo componente: por exemplo, tamanho, workbench selecionada, aberta/fechada e subestado Git, mantendo a composição dos componentes menores. Não duplicar páginas nem frames para esses estados.

Variantes representam estados ou aparências comprovados. Não gerar combinações inventadas. O plano identifica o dono do estado e garante que o controle real altera o alvo correto. Dependências recursivas ou não resolvidas devem ser diagnosticadas antes da emissão.

## Variáveis e interações

Tema usa variáveis e modos ligados aos nós. Idioma usa variáveis de texto e modos, preservando espaços e quebras do código. Tema e idioma não criam página nem frame. Botões reais acionam as mudanças nos dois sentidos.

Abas e estados visuais viram variantes e actions. A estrutura de hotspot e instância deve seguir o comportamento comprovado no Figma real. Timing declarado pode ser traduzido para Smart Animate; timing não comprovado nunca é inventado. Se a ação for conhecida, a troca simples permanece mesmo sem animação.

Ações com backend não executam o serviço no Figma. Seus estados visuais conhecidos podem ser representados com limitação. Links internos apontam ao frame correspondente da rota e breakpoint, quando o destino concreto estiver disponível.

## Rotas e frames

Uma página Figma por rota, com componentes organizados e três frames montados com instâncias: mobile 390, tablet 834 e desktop 1440. Fundo da página `#1d1d1d`; o fundo da tela é fill do próprio frame ligado à variável. Os componentes pertencem ao sistema do projeto, não a uma rota proprietária. A vinculação entre páginas e a atualização das instâncias devem ser provadas na emissão atual no Figma real.

## Layout

Com medição disponível, aplicar auto layout quando a simulação do relayout reproduzir a geometria capturada na tolerância. Sem medição, representar apenas o que for sustentado pelo código e declarar layout e geometria como não medidos; não alegar que a simulação foi validada. Preservar direção, padding, gap, alinhamento, wrap e sizing. Elementos posicionados e flutuantes saem do fluxo quando apropriado. Hug só onde o conteúdo realmente preenche o tamanho; não usar hug para mascarar folga ou tamanho fixo.

## Emissão

Um único caminho de produção consome o plano aprovado. O emissor gera um mapa código → modelo → plano → nó gravado. Campos do schema só entram com evidência de fonte pública corroborada ou experimento nativo. A decodificação verifica estrutura; clique e aparência exigem Figma real.
