# briefingjs — visão de produto

briefingjs é um utilitário instalado globalmente que leva um projeto web existente para um Figma editável. Ele analisa código, framework, builder e bibliotecas para preservar componentes, composição, estados e interações. O retorno do Figma ao código é uma direção futura.

## O problema

A captura visual de uma página não identifica por si só as definições de componentes, seus usos e comportamentos. Ao redesenhar a interface, o desenvolvedor pode perder a relação com o projeto que já existe.

## Proposta

O briefingjs parte do código e se integra ao build do projeto. O Chromium mede o renderizado e ajuda a comparar o resultado. O projeto analisado não precisa adicionar briefingjs ao seu `package.json` nem ao seu `node_modules`; o build normal deve continuar intacto.

Primitivos visuais usados viram componentes individuais no Figma. Eles são compostos do menor para o maior e instanciados nos usos. Estados viram variantes e interações quando houver evidência. Tema e idioma ficam em variáveis e modos, e os três breakpoints ficam em frames de uma página por rota.

## Estado

O PR #57 removeu o código e os testes versionados da implementação anterior. A reconstrução descrita nesta documentação é plano, não capacidade comprovada nesta base. Os labs e saídas históricas permanecem como referência. Não use um teste antigo, um arquivo anterior ou uma importação histórica para afirmar que a emissão atual funciona.

## Prova

A entrega deve incluir o arquivo da emissão atual, seus relatórios e a prova no Figma real, com tema, idioma, abas e navegação exercitados. Fidelidade dos frames e animação têm vereditos próprios. Consulte [gates e provas](gates.md).
