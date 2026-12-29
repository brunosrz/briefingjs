# briefingjs — pitch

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

briefingjs é um projeto de ferramenta local que busca transformar
aplicações web em documentos Figma editáveis. A proposta é combinar o
que o navegador mede com o que o código e o build sabem sobre a
interface.

## O problema

O fluxo comum começa com uma interface que já funciona, mas precisa de
trabalho visual. Uma captura leva os pixels ao Figma, mas não explica de
quais componentes, rotas, estilos e assets eles vieram. A equipe acaba
reconstruindo e mantendo uma representação que pode se afastar do site.

## A proposta

briefingjs conecta a aplicação, o sistema de build, a captura renderizada
e o Figma. O objetivo é levar a interface existente para revisão visual
sem perder o contexto do projeto.

O fluxo pretendido:

1. Detectar framework, builder e libs pelos contratos TypeScript.
2. Construir ou iniciar o site e abrir a saída real no navegador.
3. Gerar componentes e variantes, variáveis/modes e animações do
   código como troca de variante com Smart Animate.
4. Gerar por último a página única com componentes e 3 frames
   (mobile, tablet, pc) com instâncias e emitir o documento Figma e dados para inspeção e comparação.

## O que existe hoje

O repositório tem CLI, captura, builders, emissão de arquivos Figma,
relatórios e comparação. Os labs HTML e React/TanStack servem para
desenvolver e comparar o fluxo. Uma emissão histórica abriu no Figma
real; isso só comprova que aquela emissão abriu.

**A fidelidade visual ainda não está resolvida.** A importação histórica
de um `.fig` não prova esta emissão. O estado do produto e os limites
conhecidos estão documentados em [`briefingjs.md`](briefingjs.md) e
[`auditoria.md`](auditoria.md).

## Capturas de referência — tema escuro

Estas imagens foram geradas pelo pipeline Playwright em tema escuro e
mostram o site de origem em dois viewports. São entradas de referência
da captura; não são renders do `.fig`.

**Desktop — site TanStack capturado em tema escuro:**

![Captura Playwright em tema escuro do site TanStack em viewport desktop](assets/pitch/tanstack-capture-wide-dark.png)

**Mobile — o mesmo site em tema escuro:**

![Captura Playwright em tema escuro do site TanStack em viewport mobile](assets/pitch/tanstack-capture-mobile-dark.png)

## Paleta gerada

Esta paleta agrega cores identificadas pelo briefingjs no lab TanStack.
As entradas `NaN` visíveis são um defeito do resultado atual.

![Paleta gerada pelo briefingjs no lab TanStack](assets/pitch/palette-tanstack.jpg)

## Critério e próximos passos

O critério principal é comparar a emissão lado a lado com o site real.
Importar o `.fig` e passar testes automatizados não bastam. O trabalho
prioritário é a refatoração componentes-primeiro (issue #4) com
prova no Figma real clicando tema, idioma e aba na página única.

O fluxo **Figma → código** é uma direção futura. Não está implementado.

Para arquitetura, compatibilidade e evidências do repositório, consulte
[`briefingjs.md`](briefingjs.md), [`arquitetura.md`](arquitetura.md) e
[`auditoria.md`](auditoria.md).
