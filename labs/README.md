# lab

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

Aplicações de referência organizadas por stack. `html` e `tanstack`
são os labs com site; as demais pastas registram experimentos e
implementações em diferentes estágios. O plano está em
[`../docs/STACKS-DE-TESTE.md`](../docs/STACKS-DE-TESTE.md).

- [TanStack (Vectora)](tanstack/README.md)
- [vinext](vinext/README.md)
- [Remix](remix/README.md)
- [Vue + Nuxt](vue-nuxt/README.md)
- [Svelte + SvelteKit](svelte/README.md)
- [Angular](angular/README.md)
- [Astro](astro/README.md)
- [Solid](solid/README.md)
- [Qwik](qwik/README.md)
- [HTML](html/README.md)

Use `scons dev --<lab>` para iniciar um lab suportado pelo alvo `dev`.
Use `scons build-check --<lab>` para verificar um lab. A comparação
cruzada HTML × TanStack ocorre quando ambos são verificados juntos.
