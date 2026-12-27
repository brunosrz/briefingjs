# briefingjs — pitch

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

1. Descobrir a aplicação e o sistema de build.
2. Construir ou iniciar o site e abrir a saída real no navegador.
3. Medir a interface e relacionar os elementos à estrutura e aos assets.
4. Emitir um documento Figma e dados para inspeção e comparação.

## O que existe hoje

O repositório tem CLI, captura, builders, emissão de arquivos Figma,
relatórios e comparação. Os labs HTML e React/TanStack servem para
desenvolver e comparar o fluxo. Uma emissão histórica abriu no Figma
real; isso só comprova que aquela emissão abriu.

**A fidelidade visual ainda não está resolvida.** A importação histórica
de um `.fig` não prova esta emissão. O estado do produto e os limites
conhecidos estão documentados em [`briefingjs.md`](briefingjs.md) e
[`auditoria.md`](auditoria.md).

## Capturas de referência

Estas imagens foram geradas pelo pipeline Playwright e mostram o site de
origem em dois viewports. São entradas de referência da captura; não são
renders do `.fig`.

**Desktop — site TanStack capturado pelo Playwright:**

![Captura Playwright do site TanStack em viewport desktop](assets/pitch/tanstack-capture-wide.png)

**Mobile — o mesmo site em viewport mobile:**

![Captura Playwright do site TanStack em viewport mobile](assets/pitch/tanstack-capture-mobile.png)

## Artefato gerado

Esta paleta foi gerada pelo briefingjs no lab TanStack e copiada para
`docs/assets/pitch/` para o preview do Markdown. As entradas `NaN`
visíveis são um defeito da saída atual; a imagem documenta trabalho em
aberto, não um resultado fiel.

![Paleta gerada pelo briefingjs no lab TanStack](assets/pitch/palette-tanstack.jpg)

## Critério e próximos passos

O critério principal é comparar a emissão lado a lado com o site real.
Importar o `.fig` e passar testes automatizados não bastam. O trabalho
prioritário é acertar medidas reais, contenção e geometria, tornar as
divergências fáceis de inspecionar e só então ampliar a cobertura de
componentes, estados e stacks.

O fluxo **Figma → código** é uma direção futura. Não está implementado.

Para arquitetura, compatibilidade e evidências do repositório, consulte
[`briefingjs.md`](briefingjs.md), [`arquitetura.md`](arquitetura.md) e
[`auditoria.md`](auditoria.md).
