# Instruções para agentes

## Ordem de geração — componentes primeiro, página única por último (2026-12-28)

Modelo vigente (issue #4): **detecta** framework, builder e libs pelos
contratos TypeScript (`src/frameworks/`, `src/builders/`, `src/libs/`,
tipos em `src/vtypes/`); **gera componentes e variantes primeiro**
(componente reativo como o Playground é uma seção com variantes por
aba/estado, não páginas regeneradas); **paleta como variáveis/modes**
ligadas em todos os nós, sem cor solta; **idioma dentro da página**
(variável de texto + auto-layout absorvendo diferença de tamanho);
**animações do código** (Motion ou o sistema que for: duração, easing,
spring, gatilho) viram **troca de variante com Smart Animate** e
actions do Figma; **página única por último** por rota — uma só,
com os componentes e os 3 frames (mobile, tablet e pc) organizados
nela, frames montados com instâncias (Bruno, 2026-12-28). Tema não
gera página nem frame, idioma não gera página nem frame, opção de
componente não gera página nem frame; breakpoint só separa frame
dentro da página única. Nomes de pastas/arquivos do export só
em inglês (`briefingjs.fig`, `palette/`, `report.md`, `proof.txt`).

Estado honesto: esta ordem é o desenho aprovado em 2026-12-28 e os
checks dela na issue #4 seguem **em aberto** até prova no Figma
real. A produção (`emitAll`) emite pelo caminho unificado
(`generateBundleFig`): página única fiel com a mecânica do plano
fundida na mesma mensagem — Playground como component set com
variante por aba e hotspot TEXT do rótulo direto no símbolo
com Smart Animate do timing do CSS (alvo do botão interno do
experimento ampliado nativo 2026-12-28; reaction aninhada não
trocou nem plain e quadro transparente não recebe clique),
locale como
coleção com binding de texto, tema por mode sem âncora explícita
(Escuro inicial) e reactions nos botões reais de tema/idioma.
Não há emissor paralelo de tela por combinação no caminho de
produção; gate do plano reprovado não emite byte. A suíte de testes do modelo antigo foi
removida nesse primeiro commit; teste novo entra vermelho antes do
código. Prova de fidelidade continua sendo o Figma real da emissão
atual, clicando tema, idioma e aba na página única, com veredito de
animação separado do de frame — teste verde não prova export.

## Escopo do repositório

`briefingjs` é um monorepo Bun/TypeScript. O pacote principal fica na raiz, os adaptadores e pipelines ficam em `src/`, os sites de referência ficam em `labs/` e as emissões de exemplo ficam em `export/`.

Antes de alterar uma área, consulte o README correspondente e confirme as afirmações no código e nos testes. Documente como provado apenas o que existe e é exercitado; diferencie implementação, cobertura e plano.

## Comandos

- `scons help`: lista os alvos disponíveis.
- `scons check`: verificações de qualidade configuradas no SCons.
- `scons typecheck`: checagem TypeScript.
- `scons test`: testes TDD do modelo novo, descobertos em `tests/` e
  `tools/*.test.mjs` (sem teste ainda, reporta e passa).
- `scons build-check --tanstack` ou `scons build-check -- tanstack`: build e verificação de um lab.
- `scons dev --tanstack` ou `scons dev -- tanstack`: servidor de desenvolvimento do lab.
- `bun run typecheck` e `bun run test`: alternativas definidas no `package.json` da raiz.

Rode as verificações pertinentes à mudança (pre-commit, typecheck,
testes TDD tocados, build-check quando a emissão mudar) e informe
quais comandos foram executados e o resultado.

## Organização

- `src/core`: contratos e lógica compartilhada.
- `src/builders`: integração com sistemas de build.
- `src/detect`: descoberta e configuração.
- `src/capture`: captura de páginas e estilos.
- `src/emit`: geração dos artefatos.
- `src/compare`: validação e comparação.
- `src/vtypes`: tipos compartilhados.
- `tests/`: testes TDD do modelo novo (a suíte do modelo antigo foi
  removida em 2026-12-28; teste novo entra vermelho antes do código).
- `labs/tanstack`: aplicação de referência React/TanStack, servida com Vite e Nitro.
- `export/<lab>`: resultados gerados de captura/emissão; trate como saída, não como fonte de implementação.

## Regras de mudança

- Preserve TypeScript estrito e os tipos de domínio existentes; evite `any`.
- Mantenha a saída normal do builder intacta e trate a emissão do briefingjs conforme os contratos e gates de segurança existentes.
- Ao mudar comportamento de `src/`, siga TDD: teste vermelho primeiro,
  código depois, no mesmo PR da refatoração; mantenha a documentação
  relacionada coerente com a ordem de geração acima.
- Em `labs/tanstack`, preserve a paridade de conteúdo e estados com `labs/html`; verifique dependências em `labs/tanstack/package.json` antes de afirmar que uma biblioteca está em uso.
- Não edite arquivos gerados em `labs/tanstack/src/routeTree.gen.ts` manualmente. Edite as rotas e deixe o gerador atualizar o arquivo quando o build for solicitado.
- Não altere artefatos em `export/` para corrigir documentação. As saídas podem ser grandes e conter dados derivados; regenere-as apenas quando isso fizer parte do pedido.
- Use caminhos relativos do repositório nos Markdown e mantenha links locais válidos.

## Documentação

Escreva em português claro, com comandos e nomes de arquivo copiados do estado atual do repositório. README de lab descreve a aplicação e como executá-la; documentação em `docs/` descreve arquitetura, evidências e planos. Não promova intenção ou histórico a capacidade atual sem evidência atual.

## Sem worktree (Bruno, 2026-12-28)

Trabalho futuro só no clone principal do repositório, trocando de
branch nele. Nada de `git worktree` nova nem clone paralelo pra
codar: worktree espalha trabalho commitado e nunca pusheado e
arquivo sujo esquecido. Antes de encerrar qualquer bloco, conferir
`git status` e commits à frente do remoto e empurrar o que for
válido na branch certa da stack, sem merge.
