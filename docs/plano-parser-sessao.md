# Parser, sessão e fluxo natural do aplicativo

Este é o plano da [issue #64](https://github.com/brunosrz/briefingjs/issues/64), detalhado no [plano de desenvolvimento](plano-desenvolvimento.md). O relato de 126 capturas de login no Vectora orienta a investigação; reproduzir a causa na implementação atual é uma etapa de prova, não uma conclusão já verificada.

**Parser gera; navegador mede.** Código e builder fornecem a estrutura. Uma rota protegida conhecida não deve ser omitida ou representada por uma captura da tela de login. Dados externos não disponíveis geram placeholders identificados; padrões dinâmicos cujos parâmetros não sejam conhecidos ficam declarados sem IDs inventados.

A emissão sem backend, sessão ou navegador é objetivo ainda não implementado. Quando o modelo e os gates essenciais permitirem, ela deve sair com os frames não medidos e limitações localizadas. Estrutura inconsistente ou falha de segurança continua bloqueando a publicação.

A observação usa o servidor e o fluxo do próprio aplicativo, inclusive middleware e proxy. O Vectora configura no Vite proxy para o backend; a presença de usuário local ou sessão em outro navegador não garante cookies no contexto de medição. A sessão deve ser comprovada no contexto autorizado, sem gravar credenciais em config, relatórios ou artefatos. Não encerrar processos que o briefingjs não iniciou.

Implementação inicial: `src/capture/app-server.ts` aceita anexação a um endereço informado ou inicialização de um comando explícito, espera respostas HTTP configuradas e tenta limpar processos próprios em erro, timeout ou cancelamento. A resposta não comprova identidade nem autenticação; a limpeza da árvore inteira de processos também permanece não comprovada. A rotina ainda não descobre o fluxo do builder, não inicia navegador e não captura telas. `briefingjs probe-app <url>` consulta somente um servidor existente.

Testar backend e sessão disponíveis, sessão ausente, backend ausente e navegador ausente. Capturas de diagnóstico devem ser tratadas como potencialmente sensíveis e disponibilizadas somente após tratamento seguro; falha não relacionada à segurança não deve apagar evidência segura.

O critério final confronta o inventário por rota com o código, compara o que foi medido com a mesma rota e estado, e distingue prova estrutural, medição e interação no Figma.
