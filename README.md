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

Estado honesto: esta ordem é o desenho aprovado em 2026-12-28 e os
checks dela na issue #4 seguem **em aberto** — a `src/` ainda emite
pelo modelo antigo (tela por combinação, as 35 telas), aposentado
como modelo, e a refatoração entra em um único PR no topo da stack,
commit a commit em TDD. A suíte de testes do modelo antigo foi
removida nesse primeiro commit; teste novo entra vermelho antes do
código. Prova de fidelidade continua sendo o Figma real da emissão
atual, clicando tema, idioma e aba na página única, com veredito de
animação separado do de frame — teste verde não prova export.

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

1. Detecta framework, builder e libs pelos contratos TypeScript.
2. Constrói ou inicia a aplicação conforme a integração disponível e
   captura o renderizado com medidas reais.
3. Gera componentes e variantes, variáveis/modes de paleta e idioma,
   e interações/animações como troca de variante.
4. Gera por último a página única com componentes e os 3 frames
   (mobile, tablet, pc) com instâncias e
   emite `briefingjs.fig`, bundle, prova, paleta e relatórios.

O build normal do site deve continuar intacto. O navegador é necessário
para afirmar medidas visuais reais; resultados baseados em fetch ou
estimativas precisam ser tratados como modo degradado.

## Estado do projeto

O repositório tem labs HTML e React/TanStack, CLI, captura, builders,
emissão Figma, relatórios e gates de comparação e segurança. Há uma
prova histórica de importação no Figma, mas ela não comprova que cada
emissão atual esteja visualmente fiel. Os limites conhecidos estão em
[docs/auditoria.md](docs/auditoria.md); relatórios de cada execução são
gerados localmente em `export/<lab>/`.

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
`bun run build`, `bun run typecheck` e `bun run test` (testes TDD do
modelo novo, descobertos em `tests/`; a suíte antiga foi removida);
os alvos SCons documentam o fluxo completo em [`SConstruct`](SConstruct).

## Estrutura

- `src/`: CLI, captura, builders, emissão, comparação e tipos.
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
