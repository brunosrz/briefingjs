# `.fig` direto — estudo e prova

## O formato

- `.fig` é um **ZIP** (STORE) com `canvas.fig`, `meta.json` e
  `thumbnail.png`; imagens entram como entradas nomeadas pelo hash.
- `canvas.fig` começa com o magic `fig-kiwi`, versão u32 LE e
  chunks com tamanho prefixado: chunk 0 é o **schema kiwi**
  comprimido, chunk 1 é a **mensagem** comprimida (deflate raw nos
  arquivos antigos, zstd nos novos).
- Kiwi (Evan Wallace): schema binário com definições enum/struct/
  message; mensagem é `(id do campo, valor)* 0`, struct é campos em
  ordem, enum é varuint, varint é zigzag LEB128, float tem os bits
  rotacionados com o expoente primeiro, string é NUL-terminada.
- O documento real é uma mensagem com `nodeChanges` (lista plana de
  nós, ~390 campos possíveis por nó) — o arquivo carrega o próprio
  schema, então dá pra decodificar sem conhecer os tipos antes.

## O que já funciona aqui

`packages/builder/src/kiwi.ts` + `fig.ts`, com testes:

- Codec kiwi genérico: codificar/decodificar schema e mensagem
  (bool, byte, int, uint, float, string, enum, struct, message,
  arrays), validado contra um exemplo de bytes conhecido do formato.
- Contêiner `.fig`: ler e escrever o ZIP + `canvas.fig`
  (deflate; zstd na leitura quando o Node expõe
  `zstdDecompressSync`).
- Round-trip provado com schema sintético no espírito do
  `NodeChange`: escrever, reler, adicionar um frame, regravar,
  reparsear.

## O que falta (sem promessa)

- **Nenhum `.fig` real foi lido ainda**: não havia arquivo de
  exemplo no ambiente. Falta exportar um do Figma real, decodificar
  o schema verdadeiro e confirmar que o nosso codec aguenta os
  ~390 campos e os blobs de geometria.
- **Abrir no Figma**: gerar um `.fig` a partir do bundle e o Figma
  aceitar é a prova que falta — exige o Figma desktop logado.
- Mapear bundle → `NodeChange` (fills, Auto Layout, texto,
  instâncias) e variáveis/modos no formato interno.
- O formato é interno e não documentado oficialmente: pode mudar
  numa atualização do Figma. O plugin continua sendo o caminho
  suportado; o `.fig` direto é atalho, não fundação.
