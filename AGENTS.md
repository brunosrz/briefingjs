# Instruções para agentes

## Escopo do repositório

`briefingjs` é um monorepo Bun/TypeScript. O pacote principal fica na raiz, os adaptadores e pipelines ficam em `src/`, os sites de referência ficam em `labs/` e as emissões de exemplo ficam em `export/`.

Antes de alterar uma área, consulte o README correspondente e confirme as afirmações no código e nos testes. Documente como provado apenas o que existe e é exercitado; diferencie implementação, cobertura e plano.

## Comandos

- `scons help`: lista os alvos disponíveis.
- `scons check`: verificações de qualidade configuradas no SCons.
- `scons typecheck`: checagem TypeScript.
- `scons test`: testes do pacote e validadores.
- `scons build-check --tanstack` ou `scons build-check -- tanstack`: build e verificação de um lab.
- `scons dev --tanstack` ou `scons dev -- tanstack`: servidor de desenvolvimento do lab.
- `bun run typecheck` e `bun test ...`: alternativas definidas no `package.json` da raiz.

Não rode verificações ou testes sem solicitação explícita. Ao relatar mudanças, informe quais comandos foram executados.

## Organização

- `src/core`: contratos e lógica compartilhada.
- `src/builders`: integração com sistemas de build.
- `src/detect`: descoberta e configuração.
- `src/capture`: captura de páginas e estilos.
- `src/emit`: geração dos artefatos.
- `src/compare`: validação e comparação.
- `src/vtypes`: tipos compartilhados.
- `tests/`: testes por área e testes de integração.
- `labs/tanstack`: aplicação de referência React/TanStack, servida com Vite e Nitro.
- `export/<lab>`: resultados gerados de captura/emissão; trate como saída, não como fonte de implementação.

## Regras de mudança

- Preserve TypeScript estrito e os tipos de domínio existentes; evite `any`.
- Mantenha a saída normal do builder intacta e trate a emissão do briefingjs conforme os contratos e gates de segurança existentes.
- Ao mudar comportamento de `src/`, atualize os testes pertinentes quando a tarefa incluir testes e mantenha a documentação relacionada coerente.
- Em `labs/tanstack`, preserve a paridade de conteúdo e estados com `labs/html`; verifique dependências em `labs/tanstack/package.json` antes de afirmar que uma biblioteca está em uso.
- Não edite arquivos gerados em `labs/tanstack/src/routeTree.gen.ts` manualmente. Edite as rotas e deixe o gerador atualizar o arquivo quando o build for solicitado.
- Não altere artefatos em `export/` para corrigir documentação. As saídas podem ser grandes e conter dados derivados; regenere-as apenas quando isso fizer parte do pedido.
- Use caminhos relativos do repositório nos Markdown e mantenha links locais válidos.

## Documentação

Escreva em português claro, com comandos e nomes de arquivo copiados do estado atual do repositório. README de lab descreve a aplicação e como executá-la; documentação em `docs/` descreve arquitetura, evidências e planos. Não promova intenção ou histórico a capacidade atual sem evidência atual.
