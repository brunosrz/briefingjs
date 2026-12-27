# briefingjs

**Extensão pros sistemas de build — em vez de buildar código,
builda Figma.**

O briefingjs não é mais um capturador de tela solto por fora do
projeto, nem um builder concorrendo com o builder que o app já usa.
Ele é o escapamento stage 2/3 que encaixa no motor: **Nitro, Turbo,
Vite e os demais motores de build são o motor** — não prova, não
referência, motor. O briefingjs aproveita os mesmos processos desse
build (descoberta de rotas, grafo de módulos, presets, hooks,
emissão de artefato e manifesto) e troca a saída: onde o motor
emitiria código, o briefingjs emite Figma — `.fig`, bundle e prova com
theme em variáveis, componentes criados uma vez e reusados como
instâncias, Layout automático bem feito e telas em vários tamanhos.

E não é só React e Tailwind pra Figma: somos os primeiros a não ser
apenas isso. O conceito vale pra qualquer stack que tenha um sistema
de build — React, Vue, Svelte, Angular, HTML puro e o resto da
[lista de compatibilidade](docs/COMPATIBILIDADE.md). O código
continua sendo a fonte da verdade; o Figma vira um espelho fiel
dele — e o caminho de volta (figma to code) gera código a partir do
mesmo espelho.

> **Por que briefingjs?** Briefing é o documento que descreve o que vai ser
> construído. Aqui ele nasce ao contrário: a partir do código pronto.
> Estamos brifando a partir do código — código ⇄ Figma é exatamente isso.

## Por que existe

Prototipar na mão cria uma segunda fonte da verdade que apodrece:
botão desenhado na tela não é o botão do sistema, cor copiada não é o
token, espaçamento no olho não é o `gap-2`. Aqui, cada componente é
criado **uma vez** e reusado como instância onde o código usa ele —
mudou o componente, muda em todo lugar, igual no React.

Os concorrentes ocupam uma pista só: capturam uma tela, colam um
trecho de código ou convertem um frame — todos por fora, sem saber
como o projeto builda. Ninguém pluga no sistema de build pra
aproveitar o processo inteiro e emitir Figma como artefato do build.
É aí que o briefingjs ataca — lista completa em
[`docs/CONCORRENTES.md`](docs/CONCORRENTES.md).

## As peças

Um pacote só, global, fora do projeto brifado — igual
Vercel/Wrangler/Fly.io: instala uma vez na máquina, roda em
qualquer projeto, não entra no `package.json` dele nem polui o
`node_modules`. Ele executa código do projeto sim: roda o builder
dele, analisa o que está lá e gera arquivos ali dentro — a
exportação Figma e um `briefingjs.json` de config na raiz (na
primeira rodada descobre sozinho e grava; depois lê a config e
respeita override manual).

```text
briefingjs/                     pacote npm único, instalação global
  src/
    cli/        init / doctor / build / validate (bin briefingjs)
    core/       contratos, bundle-grafo, theme, segurança
    builders/   encaixe por motor (nitro/vite/next...)
    detect/     descobre o motor e o briefingjs.json
    emit/       saída Figma: .fig, bundle, prova, paleta, relatório
    compare/    gabarito + comparador + mutação + equivalência
  labs/         régua multi-stack (html e tanstack com site)
  old/          base antiga aproveitável (captura, codec, plugin)
  docs/         arquitetura, auditoria, compatibilidade, checklist
```

Extensões de navegador, VS Code e Figma são pra depois, fora do
pacote npm; quando chegarem, consomem o mesmo bundle. O plugin do
Figma antigo vive em `old/figma/` como base — importação completa
no Figma real ainda não foi provada. Server/backend não é
necessário por hora: sem servidor, tudo roda na máquina do
usuário, offline e sem custo.

Uso:

```bash
briefingjs build [pasta]     # build normal intacto + Figma junto
briefingjs init [pasta]      # descobre e grava briefingjs.json
briefingjs doctor [pasta]    # diagnóstico legível, exit code honesto
briefingjs validate [pasta]  # comparador sobre artefatos existentes
```

Também dá pra encaixar no motor como plugin Vite
(`import { briefingjs } from "briefingjs"`), disparando no hook
`compiled` do Nitro com o `.output` pronto; falha do briefingjs é
isolada e declarada no manifesto, sem derrubar o build do site,
salvo `failOnError` explícito.

## Arquitetura

Motor de conversão único, compartilhado pelas quatro peças — e
atenção ao vocabulário: o **motor de build** é o do projeto do
usuário (Nitro, Turbo, Vite...); o briefingjs é a extensão que encaixa
nele. Captura (renderizado + código-fonte) vira um modelo
intermediário de nós, componentes, variantes e tokens; cada peça é
uma porta de entrada ou saída desse modelo. O builder é a peça que
pluga nos motores de build; plugin, navegador e VS Code são portas
em volta do mesmo modelo. Um código só, em TypeScript — língua franca do
plugin, das extensões e do package. O miolo pesado (parse,
encode/decode do `.fig`) pode virar Rust com binding N-API quando a
performance provar que precisa; começar assim seria gastar chakra à
toa.

Sem servidor, tudo roda na máquina do usuário: funciona offline,
custa zero e o código dele não sai do computador dele. Quando o
servidor entrar, ele chama o mesmo motor — nada é reescrito.

## Compatibilidade

O builder precisa encaixar no build do app alheio sem quebrar:
React, Vue, Svelte, Angular, HTML+CSS puros; Tailwind, Radix,
shadcn/ui, Motion e o resto da lista enorme em
[`docs/COMPATIBILIDADE.md`](docs/COMPATIBILIDADE.md). A estratégia é
integrar com cada sistema de build — aproveitar descoberta de
rotas, grafo, presets e hooks do motor em vez de contornar o motor
subindo um servidor solto por fora. Capturar o renderizado continua
fazendo parte ("se roda no navegador, a gente captura"), mas sobre
o artefato que o build de verdade produziu, não sobre um rascunho de
dev server.

## Infra do repo

Padrão dos repos do Bruno, sem brincadeira:

- **Pre-commit** formatando, passando lint e achando erros: hooks
  básicos, prettier (markdown/html/css/yaml), Biome (lint+format
  JS/TS/JSON, `any` proibido), typecheck forte, ruff quando houver
  Python.
- **Tipagem forte obrigatória**: TypeScript `strict` +
  `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` nos
  pacotes TS, typecheck de src e testes no pre-commit e no CI.
- **Testes obrigatórios**: unitários e de ponta a ponta (builder,
  plugin, validador da prova, lab HTML na régua) — `scons test`
  roda tudo e falha se algo quebrar.
- **SConstruct canivete suíço**: `scons` sem alvo (ou `scons help`)
  mostra a ajuda com todos os alvos —
  `scons check|typecheck|test|prova|lint|format|build|install|uninstall|dist|deploy|clean|dev`
  — `scons dev --html`, `scons dev --tanstack` ou
  `scons dev -- html|tanstack|...` serve o lab (html via uv
  em :8000, outros pelo dev server da stack); `scons build-check`
  builda todos os labs com site (`scons build-check --tanstack` ou
  `scons build-check -- tanstack` só naquele) e valida a prova `.txt` e
  o `.fig` (seções, componentes, theme, VAZIO); peça ainda vazia
  reporta e pula, o resto falha com exit != 0. Clone limpo
  funciona direto: alvo que precisa de dependência roda
  `bun install` sozinho antes, se o `node_modules` faltar ou
  estiver desatualizado.
- **Usar o briefingjs**: pacote único com bin global `briefingjs`
  (`init|doctor|build|validate`, acima); bin compilado instalado
  pelo symlink foi provado nos dois labs (PR #8). A saída Figma
  vai pra pasta configurada (`export/<nome>/` por padrão) na raiz, fora da pasta de origem, ao lado do
  artefato intacto do build normal: `.fig`, bundle-grafo, gabarito,
  prova `.txt`, paleta, relatório `.md`/`.pdf` e manifesto.
- **GHA é o CI/CD**: checks do PR rodam qualidade/testes/build;
  distribuição (npm, releases, extensões) é decisão posterior,
  sem promessa nesta rodada.

## Estado atual

Honesto, sem promessa disfarçada de entrega. Checklist completo
da issue #4, item a item com evidência:
[`docs/issue-4-checklist.md`](docs/issue-4-checklist.md).
Arquitetura em [`docs/arquitetura.md`](docs/arquitetura.md),
auditoria/comparador em [`docs/auditoria.md`](docs/auditoria.md),
matriz de compatibilidade com evidência em
[`docs/COMPATIBILIDADE.md`](docs/COMPATIBILIDADE.md).

- **Figma real provado no lab html em 2026-12-26** (quinta rodada
  de importação: [https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html](https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html)).
  Isso prova aquele `.fig` naquele lab; **esta emissão não é
  reimportada automaticamente** — manifesto e comparador registram
  `figmaRealEvidence` com a prova histórica e
  `thisEmissionReimported: false`, e o gate `figma-real` segue em
  limitação até reimportação registrada da emissão em questão.
- **Build junto provado** nos labs vanilla (`labs/html`) e
  Vite+TanStack+Nitro (`labs/tanstack`), via CLI e via bin
  compilado instalado: build normal intacto, artefato de produção
  servido, gabarito separado, `.fig`/bundle/prova/paleta/relatório
  emitidos na mesma rodada (PR #8, sem merge; decisão e merge são
  do Bruno).
- **Comparador com gabarito** reprova o que tem que reprovar:
  nomes genéricos de componente nos dois labs e theme contaminado
  no tanstack (1670 tokens) são achados apontando o nó, não
  carimbo. Mutações obrigatórias da issue e extras são pegas;
  equivalência semântica html×tanstack e diff de screenshot por
  seção/breakpoint existem como comparadores; o pipeline captura
  screenshot de viewport nos drivers Playwright/CDP e alimenta o
  diff com par de **determinismo rotulado** (mesma tela, duas
  capturas — não é site × export), e renders externos declarados
  em `screenshotRenders` entram como par site × export. A
  equivalência dos labs reais ainda não zerou.
- **Paints ainda não ligados a variáveis** na base atual
  (contado no manifesto, limitação no relatório): paleta
  catalogada não é theme ligado.
- **Segurança**: emissão em quarentena com varredura do conjunto
  completo (manifesto, bundles, gabarito, compare-report, paleta,
  screenshots e `.fig` decodificado via `lerFig`; `.aco` UTF-16BE,
  PDF `Tj` desescapado/juntado, JPG por fonte+metadado), com
  `security.scannedPaths` conferido contra o emitido. Achado
  bloqueante não promove artefato pro destino e a CLI sai 1.
  Licença de asset é por evidência — nada de origem inventada por
  formato de URL: remoto sem declaração em `sites[].assets[]`
  bloqueia, fonte só referenciada é aviso, `background-image` e
  `@font-face` são coletados. Gate `prova-txt` parseia a prova
  emitida contra gabarito/grafo (validate lê, não regenera;
  ausência é limitação) e o `.fig` é conferido nó a nó com
  `fig-node-map.json` (guid→graphId; não-casado é limitação,
  divergência de casado reprova). `palette.jpg` é opt-in fora do
  núcleo (`paletteJpg`/`--paleta-jpg`), README da paleta só o
  anuncia quando gerado e avisos são propagados ao manifesto.
- **Demais stacks** (Next/Nuxt/Astro/SvelteKit/Angular e o resto
  da lista): detectadas, runner genérico, sem encaixe provado;
  labs além de html/tanstack ainda não têm site.
- **Abertos**: reimportação de cada emissão no Figma real,
  identidade semântica de componente da
  fonte, rotas/tema/idioma/estado completos, animações, Monaco/
  xterm/PDF renderizados, caminho Figma → código, extensões.
