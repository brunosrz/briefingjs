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

**A fidelidade visual ainda não está resolvida.** O manifesto do lab
TanStack marca a reimportação no Figma como não provada nesta emissão e
o relatório registra limitações no casamento estrutural do `.fig`.

## Artefatos gerados pelo briefingjs

Os links abaixo apontam para saídas existentes em `export/tanstack/`:

- [Arquivo Figma gerado](../export/tanstack/briefingjs.fig)
- [Relatório gerado](../export/tanstack/report.md)
- [Relatório de comparação gerado](../export/tanstack/compare-report.md)

Paleta SVG gerada pelo briefingjs:

![Paleta gerada na exportação TanStack](../export/tanstack/paleta/palette.svg)

A paleta demonstra uma saída gerada, não a fidelidade visual do arquivo
Figma. Para inspecionar o estado desta emissão, consulte o
[manifesto](../export/tanstack/briefingjs-manifest.json) e o
[compare report](../export/tanstack/compare-report.md).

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
