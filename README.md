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

Quatro peças, um modelo só — mais um servidor pra quando ele for
necessário. O motor de build é o do projeto do usuário; o briefingjs
encaixa nele:

| Peça                                                 | Papel                          | Sentido        |
| ---------------------------------------------------- | ------------------------------ | -------------- |
| [`packages/figma`](packages/figma/README.md)         | Plugin do Figma                | ⇄ os dois      |
| [`packages/builder`](packages/builder/README.md)     | Extensão dos sistemas de build | código → Figma |
| [`packages/navegador`](packages/navegador/README.md) | Extensão Chromium/Firefox      | página → Figma |
| [`packages/vscode`](packages/vscode/README.md)       | Extensão do editor             | código → Figma |
| [`server`](server/README.md)                         | Backend único no Cloudflare    | — (futuro)     |

### Plugin pro Figma — `packages/figma`

Os dois sentidos: exporta o design pra código e recebe uma URL pra
importar pro Figma. Importa também o bundle gerado pelo builder —
variáveis do theme dark/light, conjuntos de componentes com
variantes, telas montadas com instâncias. É o código que já existe
neste repo, nascido no Vectora. JS/TS obrigatório: é o que o sandbox
do Figma permite.

### Builder — `packages/builder`

Onde o briefing tem trabalho de verdade e onde ninguém tá olhando.
Só código → Figma, mas analisando **todos** os componentes e telas do
projeto, não só o que aparece numa tela — porque quem descobre rota,
resolve o grafo e sabe o que entra no artefato é o sistema de build
do próprio projeto, e o briefingjs se encaixa nele em vez de adivinhar
por fora. O usuário instala temporariamente (`bun add -d briefingjs`),
roda `briefingjs build` — no espírito de `turbo build` / `nitro build`,
porque é literalmente uma extensão desses motores — e recebe de
volta algo pronto pra usar no Figma: um arquivo `.fig` gerado
direto, sem plugin e sem localhost manual. Foco atual do projeto.

### Extensão de navegador — `packages/navegador`

Chromium e Firefox. Só exportar pra Figma, sem importar do Figma pro
código: captura a página aberta no navegador — inclusive atrás de
login, do jeito que o usuário tá vendo — e manda pro Figma, no
espírito do [Export to Figma](https://www.exporttofigma.com/).

### Extensão VS Code — `packages/vscode`

Basicamente o mesmo builder rodando pelo editor: código → Figma com
análise completa do projeto, sem sair do VS Code e sem decorar
comando.

### Server — `server`

Backend único pras quatro peças, no Cloudflare (plano free). Como o
Figma roda no navegador — inclusive em PC fraco — e o mesmo vale pra
extensão de navegador, o processamento pesado não pode depender da
máquina do usuário. **Por hora não precisamos dele**: o foco é o
builder, que roda local. O servidor entra quando alguma peça
precisar de processamento que o cliente não aguenta, conta/licença
ou sincronização — decisão de produto, não pré-requisito técnico.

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
  em :8000, outros pelo dev server da stack); `scons prova`
  builda todos os labs com site (`scons prova --tanstack` ou
  `scons prova -- tanstack` só naquele) e valida a prova `.txt` e
  o `.fig` (seções, componentes, theme, VAZIO); peça ainda vazia
  reporta e pula, o resto falha com exit != 0. Clone limpo
  funciona direto: alvo que precisa de dependência roda
  `bun install` sozinho antes, se o `node_modules` faltar ou
  estiver desatualizado.
- **Usar o builder**: `scons install` builda e instala o binário
  `briefing` em `~/.local/bin` (`PREFIX=...` pra outro lugar;
  `scons uninstall` remove). Depois, de qualquer pasta:
  `briefing build <pasta-do-projeto>` gera bundle JSON, prova `.txt`
  e `.fig` em `dist/` na raiz de onde o comando roda, nomeados pelo
  projeto (ex.: `dist/html.fig`; `--saida` troca a pasta). Flags: `--rotas`, `--tamanhos`, `--saida`,
  `--sem-navegador`, `--exigir-navegador`, `--sem-cores`,
  `--sem-relatorio`, `--ajuda`. Além do bundle/prova/.fig, cada
  build gera `dist/<projeto>-relatorio.md`/`.pdf` (análise do
  produto) e `dist/<projeto>-cores/` (paleta em
  figma-colors.json, .aco, .sketchpalette, palette.svg/pdf/jpg).
- **GHA é o CI/CD**: `ci.yml` roda qualidade, testes, build de tudo
  e dist em push/PR; `release.yml` por tag `v*` builda tudo e faz
  toda a distribuição — GitHub Release com os artefatos (zip do
  plugin, zip da extensão, vsix, tarball do builder), npm do builder
  e deploy do server no Cloudflare quando os secrets existirem.

## Estado atual

Honesto, sem promessa disfarçada de entrega:

- **Plugin**: scanner + importação validados em partes (componentes
  `ui/*` com variantes e Layout automático, registro único com
  instâncias); importação completa ainda não rodada de ponta a
  ponta no Figma real.
- **Builder**: primeira entrega funcionando — CLI `briefing build`
  detecta o projeto, sobe o dev server, captura rotas × tamanhos e
  gera o bundle (theme, componentes, telas, biblioteca reconhecida:
  shadcn/Radix/Lucide), a prova `.txt` e o `.fig`. Honesto: hoje ele
  ainda roda **por fora** do sistema de build (dev server + captura),
  não encaixado no motor. Plugar de verdade nos motores — Nitro
  primeiro, pelo estudo do processo dele — é o norte definido, não
  um recurso entregue. O plugin já importa esse bundle (testado com
  mock, não no Figma real).
- **Navegador e VS Code**: a construir.
- **Server**: pasta reservada, sem código; não é necessário por hora.
- **`.fig` direto**: codec kiwi + contêiner corrigidos contra um
  `.fig` real e contra o exportador do FigCraft
  ([docs/FIG.md](docs/FIG.md)) — leitura do arquivo real inteira e
  reescrita equivalente provadas; falta a prova final de abrir um
  gerado no Figma real.
