# briefingjs

**Do código ao Figma, com componentes, estados e contexto.**

O briefingjs é um utilitário instalado globalmente para transformar um projeto web existente em um documento Figma editável. Ele analisa código, framework, builder e bibliotecas para preservar a composição da interface. O Chromium mede e compara o renderizado.

A proposta é gerar primitivos visuais como componentes individuais, compor os maiores com instâncias e levar tema, idioma e interações para o protótipo. Cada rota recebe uma página com frames mobile, tablet e desktop.

## Referências de uma execução anterior

As imagens abaixo são capturas do site de referência geradas pelo pipeline anterior em tema escuro. Elas não provam a fidelidade do `.fig` atual.

![Site TanStack capturado em desktop, tema escuro](assets/pitch/tanstack-capture-wide-dark.png)

![Site TanStack capturado em mobile, tema escuro](assets/pitch/tanstack-capture-mobile-dark.png)

![Paleta gerada por uma execução anterior do briefingjs](assets/pitch/palette-tanstack.jpg)

A paleta histórica contém entradas inválidas visíveis. A base do PR #57 removeu a implementação anterior versionada. A reconstrução e a prova no Figma real estão pendentes. O retorno do Figma ao código é uma direção futura.

[Produto](briefingjs.md) · [Arquitetura](arquitetura.md) · [Gates e prova](gates.md)
