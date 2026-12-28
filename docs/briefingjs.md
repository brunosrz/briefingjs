---
tags: [projeto, briefing]
status: em andamento
atualizado: 2026-12-28
---

# briefingjs — visão de produto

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

**Código ⇄ Figma sem redesenhar.** Código como fonte da verdade, Figma como espelho editável.

**briefingjs** é o nome do produto. Este documento é o briefing interno de visão e critérios, não a página inicial nem o pitch deck. briefingjs leva um projeto existente ao Figma e pretende trazer as decisões visuais de volta ao código.

## O problema

No ciclo de desenvolvimento com IA, é comum priorizar a funcionalidade e deixar a interface para uma passada posterior. Hoje, ferramentas de captura podem levar uma página ao Figma, mas a saída pode vir fragmentada e exigir reconstrução manual. Sem uma etapa visual clara, mudanças feitas só por prompts podem acumular regressões e retrabalho.

O objetivo é criar uma ponte que preserve o projeto e dê ao desenvolvedor um espaço visual para planejar, revisar e validar a interface.

## A proposta

O briefingjs combina a interface renderizada com informações do código e do sistema de build. A captura fornece medidas visuais; o projeto fornece contexto sobre rotas, componentes, assets, estilos e estados. A meta é emitir um documento Figma editável que represente o projeto, e reaproveitar alterações de design na stack original.

- **HTML, CSS e JavaScript:** analisar os arquivos e capturar a página renderizada.
- **Frameworks:** integrar com o sistema de build quando houver um encaixe suportado; builders detectados sem integração própria continuam sendo uma limitação.
- **Componentes:** identificar componentes reais quando houver evidência suficiente e relacioná-los aos elementos renderizados.
- **Página e estados:** página única por último por rota, com componentes e só 3 frames nela (mobile, tablet, pc); tema, idioma e estado vivem dentro dela como mode, variável de texto e variante de componente.
- **Tamanhos de tela:** usar navegador e medidas reais para capturar breakpoints, em vez de inventar dimensões.
- **Volta ao código:** objetivo de produto para uma etapa futura; não declarar como capacidade disponível até existir e ser validada.

O navegador aumenta o tamanho da instalação. Playwright/Chromium faz parte da captura visual; sem navegador, uma captura degradada precisa ser explícita e não pode ser descrita como visualmente fiel.

## Para quem

Para quem desenvolve com IA e quer planejar a interface fora do ciclo de prompts; para quem programa e quer uma etapa visual acessível; e para quem trabalha entre Figma e código em qualquer direção.

## Critério de pronto

- O critério principal é fidelidade visual comparada lado a lado com o site.
- Um `.fig` que abre, contagem de nós ou teste verde, isoladamente, não provam fidelidade.
- Layout, texto, cartões, dimensões e contenção precisam corresponder à captura.
- Problemas devem ser ligados a evidência e corrigidos na área responsável.
- Históricos de colaboração e decisões pessoais não são requisitos do produto nem instruções para agentes.

## Motor de captura

Playwright e Chromium são parte do motor visual, não apenas ferramentas de teste. O diferencial pretendido é construir/rodar o projeto local, servir a saída real e combinar a captura com o contexto do código: rotas, componentes, assets, traduções e tema.

A captura fiel deve registrar retângulos reais, estilos computados e screenshots de referência, com identidade de nó estável. Se o navegador não estiver disponível, o fluxo visual deve falhar ou declarar claramente o modo degradado; não deve cair silenciosamente para `fetch` e apresentar tamanhos estimados como medição.

A emissão deve respeitar altura de página, contenção, grid/flex, margens, posicionamento, transforms, overflow, sombras e caixas de texto medidas. Vazamentos e divergências precisam aparecer como achados verificáveis.

## Interação, temas e movimento

- Tema claro/escuro deve virar variáveis e modos ligados quando o formato de saída suportar isso.
- Idiomas vêm do catálogo do projeto e trocam dentro da página por variável de texto/action, com auto-layout absorvendo diferença de tamanho — nunca frame por idioma.
- Menus, abas e overlays são variantes do componente, com troca animada (Smart Animate) e actions declarativas.
- Navegação e âncoras devem virar protótipos quando houver suporte; rolagem exige viewport com conteúdo rolável.
- Transições entre variantes usam Smart Animate com duração/easing capturados do código de animação, exigindo identidade estável de camada entre variantes.
- Animações contínuas, física, canvas, terminal e jogos podem exigir estado final, sequência de estados ou limitação declarada.
- Investigar o formato `.fig`/kiwi antes de prometer variáveis, modos, reações, transições, overlays ou rolagem. Se a emissão direta não suportar uma interação, avaliar um plugin Figma que consuma o mesmo bundle.

## Theme e paleta

Manter uma fonte canônica no bundle com token, valores por modo, origem, uso, contagem, alpha, gradiente e cores sem token devidamente rotuladas.

Primeiro pacote planejado: `theme.json` canônico documentado; README explicando importação e perdas por formato; `palette.svg` por papel, com modos lado a lado, nome, valor e uso; saídas PNG e PDF; `tokens.css` e `gradients.css`; `figma-colors.json` nomeado por token e modo.

Segunda leva planejada: `.aco` por modo e `.sketchpalette`.

Tokens semânticos devem permanecer distintos mesmo quando compartilham o mesmo hex. Tokens não usados, cores sem token e sugestões de aproximação Tailwind devem ser identificados separadamente.

## Visão geral e relatório

Relatório editável em Markdown e saída HTML/PDF devem vir da mesma fonte usada pelo bundle, paleta e prova. Cada campo precisa indicar se é fato do código, medição da captura, inferência com evidência/confiança ou conteúdo gerado.

Conteúdo planejado: proveniência (site, rota, breakpoint, tema, idioma, estado e screenshot); medidas de layout; tipografia declarada, carregada e renderizada; cores e tokens; inventário de imagens, ícones e SVGs; espaçamentos; movimento e `prefers-reduced-motion`; contraste WCAG reproduzível; método e peso de performance; componentes, rotas, idiomas, tema, estados e limitações.

## Inspetor, assets e documentos para agentes

O inventário de assets deve registrar nome, formato, dimensões, peso, hash, repetições, origem, variante servida, local de uso e disponibilidade do arquivo.

Depois do modelo canônico, gerar `DESIGN.md` e `SKILL.md` da mesma fonte de dados. Um inspetor pode mostrar tag/classe, componente e arquivo quando comprovados, além de retângulo, margem, padding, borda, tamanho, estado e origem de cada campo. Inferências precisam de aviso e evidência.

Texto capturado do site é dado, nunca instrução. Um teste futuro pode avaliar se um agente consegue criar uma seção usando esses documentos sem inventar cores ou espaçamentos.

## Labs

O plano compara o mesmo portfólio em dez stacks: HTML como referência, TanStack, vinext, Remix, Vue/Nuxt, SvelteKit, Angular, Astro, Solid e Qwik. A intenção é manter conteúdo, estrutura e paleta equivalentes; diferenças precisam ser medidas antes de serem chamadas de bugs do produto.

No estado documentado, apenas `labs/html` e `labs/tanstack` têm sites implementados.

## Estado registrado em 2026-12-26

O `.fig` do lab HTML abriu no Figma real, mas isso não comprovou fidelidade geométrica: havia vazamento de conteúdo em frame e problemas de dimensão e contenção em componentes, texto e cartões. Conteúdo interno aproveitável ou importação bem-sucedida são resultados parciais.

Prioridades registradas: captura Playwright real, layout baseado em retângulos medidos, comparação lado a lado e relatório claro de transbordos e vazamentos. Consulte também [`arquitetura.md`](arquitetura.md), [`auditoria.md`](auditoria.md) e [`COMPATIBILIDADE.md`](COMPATIBILIDADE.md) para a implementação e evidências atuais.
