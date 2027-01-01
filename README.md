# briefingjs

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

Estado: a stack de reconstrução contém análise parcial de fonte e observadores iniciais de Vite/Nitro. O comando `build` ainda não emite Figma; resultados do modelo anterior são históricos. Veja o [plano de desenvolvimento](docs/plano-desenvolvimento.md).

**Do código ao Figma, com o contexto do projeto junto.**

briefingjs é uma ferramenta local para transformar aplicações web em
documentos Figma editáveis. O produto analisa o código e as informações do build, com medição visual complementar, para preservar estrutura, conteúdo e
identidade dos componentes sempre que houver evidência suficiente.

O nome do produto é **briefingjs**. A meta de produto é um fluxo
**código ⇄ Figma**; hoje o trabalho principal é a exportação do código
para Figma. O retorno de alterações do Figma ao código ainda não está
implementado.

## O que resolve

Uma captura de tela mostra pixels, mas perde o contexto de como o site
foi construído. Ao redesenhar a interface em outra ferramenta, é fácil
criar uma segunda versão que diverge dos componentes, estilos e estados
reais do projeto.

briefingjs busca unir captura visual e contexto do código. A intenção é
usar o documento Figma para revisar e planejar a interface sem começar
de uma tela vazia.

## Como funciona

1. Detectar framework, builder e bibliotecas por evidências do projeto.
2. Analisar fonte e build para modelar rotas, componentes, estados e interações.
3. Planejar componentes e variantes antes dos frames e validar o plano.
4. Usar o navegador para medir e comparar quando disponível; emitir pelo caminho único com limitações declaradas.

Essas etapas descrevem o objetivo; não representam um pipeline completo já implementado. O build normal do site deve permanecer intacto.

## Estado do projeto

A reconstrução oferece `inspect` parcial de fontes e testes de observadores Vite/Nitro em cenários controlados. Ainda não há emissão Figma no comando `build`. Labs e exports anteriores são referências; uma importação histórica não comprova o head atual. Veja [auditoria](docs/auditoria.md).

O critério de qualidade é a comparação visual com o site real. Um
arquivo que abre ou um teste que passa não substitui essa validação.
Veja [o briefing de produto](docs/briefingjs.md), [a arquitetura](docs/arquitetura.md),
[a auditoria](docs/auditoria.md) e [a compatibilidade](docs/COMPATIBILIDADE.md).

## Usar o repositório

Requer Bun e as dependências definidas no monorepo. Na raiz:

```bash
bun install
scons help
scons dev --html
scons dev --tanstack
scons build-check --html
scons build-check --tanstack
```

O alvo `build-check` tenta construir e validar o lab escolhido; atualmente falha porque o comando `build` da reconstrução não foi implementado. Para equivalência
cruzada entre HTML e TanStack, verifique ambos juntos:

```bash
scons build-check
```

O comando CLI de desenvolvimento também está disponível como
`bun run build`, `bun run typecheck` e `bun run test` (testes TDD do
modelo novo, descobertos em `tests/`; a suíte antiga foi removida);
os alvos SCons documentam o fluxo completo em [`SConstruct`](SConstruct).

Para acrescentar explicitamente uma regra de proteção à pasta de saída de outro projeto:

```bash
bun src/cli/index.ts protect-output /caminho/do/projeto --directory export/briefingjs
```

O comando preserva as regras existentes e falha se houver arquivos da pasta já rastreados pelo Git. Fora de um repositório, registra a regra sem afirmar que ela está ativa. O `build` ainda não chama essa proteção automaticamente; ignorar arquivos também não substitui a verificação de segredos.

Para verificar se um servidor já iniciado responde, use `bun src/cli/index.ts probe-app http://127.0.0.1:3000/`. A resposta não comprova a identidade do aplicativo nem a sessão do navegador; o comando não inicia ou encerra o servidor.

Para observar explicitamente o build Vite de um projeto, use `bun src/cli/index.ts inspect /caminho/do/projeto --observe-vite-build` e, quando necessário, `--entry <arquivo>`. Essa opção executa o build Vite original e pode substituir sua saída configurada. Ela não executa etapas adicionais do script de pacote nem gera um arquivo Figma.

## Estrutura

- `src/`: CLI, parser, modelo e observadores em reconstrução; veja a estrutura proposta na arquitetura.
- `tests/`: testes TDD do modelo novo, um por comportamento provado
  (nasce com o primeiro commit de código da refatoração).
- `labs/`: aplicações de referência por stack.
- `export/`: artefatos gerados para inspeção, não fontes editáveis.
- `docs/`: briefing de produto, arquitetura, auditoria e evidências.

## Documentos

- [Visão de produto do briefingjs](docs/briefingjs.md)
- [Pitch do briefingjs](docs/pitch.md)
- [Arquitetura](docs/arquitetura.md)
- [Compatibilidade](docs/COMPATIBILIDADE.md)
- [Auditoria](docs/auditoria.md)
