# briefingjs

**Do código ao Figma, com o contexto do projeto junto.**

briefingjs é uma ferramenta local para transformar aplicações web em
documentos Figma editáveis. O produto combina a página renderizada com
informações do código e do build para preservar estrutura, conteúdo e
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

1. Descobre a aplicação e o sistema de build.
2. Constrói ou inicia a aplicação conforme a integração disponível.
3. Captura páginas renderizadas e reúne dados de estrutura, estilos e
   assets.
4. Emite `.fig`, bundle, prova, paleta e relatórios para inspeção.

O build normal do site deve continuar intacto. O navegador é necessário
para afirmar medidas visuais reais; resultados baseados em fetch ou
estimativas precisam ser tratados como modo degradado.

## Estado do projeto

O repositório tem labs HTML e React/TanStack, CLI, captura, builders,
emissão Figma, relatórios e gates de comparação e segurança. Há uma
prova histórica de importação no Figma, mas ela não comprova que cada
emissão atual esteja visualmente fiel. O
[relatório de comparação gerado](export/tanstack/compare-report.md)
registra limitações atuais no casamento estrutural do `.fig` e na prova
de importação desta emissão.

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

O alvo `build-check` captura e valida o lab escolhido. Para equivalência
cruzada entre HTML e TanStack, verifique ambos juntos:

```bash
scons build-check
```

O comando CLI de desenvolvimento também está disponível como
`bun run build`, `bun run typecheck` e `bun test ...`; os alvos SCons
documentam o fluxo completo em [`SConstruct`](SConstruct).

## Estrutura

- `src/`: CLI, captura, builders, emissão, comparação e tipos.
- `tests/`: testes organizados por área.
- `labs/`: aplicações de referência por stack.
- `export/`: artefatos gerados para inspeção, não fontes editáveis.
- `docs/`: briefing de produto, arquitetura, auditoria e evidências.

## Documentos

- [Visão de produto do briefingjs](docs/briefingjs.md)
- [Pitch do briefingjs](docs/pitch.md)
- [Arquitetura](docs/arquitetura.md)
- [Compatibilidade](docs/COMPATIBILIDADE.md)
- [Auditoria](docs/auditoria.md)
