# Emissão e inspeção Figma

Esta pasta está em reconstrução. O codec de `fig-container.ts` lê o envelope binário `canvas.fig` com limites explícitos de tamanho, validação dos comprimentos e compressão DEFLATE. Ele não escreve um arquivo `.fig` completo e não constitui um emissor de projeto. Streams Zstandard retornam limitação nomeada.

`fig-archive.ts` usa `yauzl` para localizar somente `canvas.fig` no ZIP, sem extrair assets, e verifica o CRC dessa entrada. `fig-schema.ts` usa [kiwi-schema](https://github.com/evanw/kiwi) para ler as definições e IDs do schema embutido com limites de tamanho e contagem. `kiwi-message.ts` percorre a mensagem com limites de profundidade, valores e tamanhos, sem gerar código a partir do schema nem guardar textos ou blobs; relata apenas contagens de registros e tipos declarados. Registros `NodeChange` não equivalem necessariamente a nós únicos, e tipos ausentes ou desconhecidos são contados separadamente.

O comando `briefingjs inspect-fig arquivo.fig` não interpreta o conteúdo completo da mensagem, não valida semanticamente o schema nem verifica as outras entradas do ZIP. CRC detecta corrupção acidental; não é autenticação nem varredura de segredos. Leia o resultado como inspeção parcial, não como prova de segurança, fidelidade ou compatibilidade com Figma.

O formato de envelope foi cotejado com [as notas públicas do OpenFig](https://github.com/OpenFig-org/openfig-core/blob/main/docs/archive.md) e com a estrutura do `export/tanstack/briefingjs.fig` histórico deste repositório. O arquivo histórico é referência de formato, não prova do head atual. A emissão segue bloqueada até que o plano, o schema, os gates e o arquivo produzido estejam integrados e comprovados.
