# Emissão e inspeção Figma

Esta pasta está em reconstrução. O codec de `fig-container.ts` lê o envelope binário `canvas.fig` com limites explícitos de tamanho, validação dos comprimentos e compressão DEFLATE. Ele não interpreta o schema Kiwi, não escreve um arquivo `.fig` completo e não constitui um emissor de projeto. Streams Zstandard retornam limitação nomeada.

`fig-archive.ts` usa `yauzl` para localizar somente `canvas.fig` no ZIP, sem extrair assets, e encaminha seu conteúdo ao codec. O comando `briefingjs inspect-fig arquivo.fig` relata versão e tamanhos; o CRC do ZIP e o schema ainda não são verificados. Leia o resultado como inspeção de envelope, não como prova de segurança, fidelidade ou compatibilidade com Figma.

O formato de envelope foi cotejado com [as notas públicas do OpenFig](https://github.com/OpenFig-org/openfig-core/blob/main/docs/archive.md) e com a estrutura do `export/tanstack/briefingjs.fig` histórico deste repositório. O arquivo histórico é referência de formato, não prova do head atual. A emissão segue bloqueada até que o plano, o schema, os gates e o arquivo produzido estejam integrados e comprovados.
