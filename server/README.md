# briefing — server

Backend único pras quatro peças — [plugin](../packages/figma/README.md),
[builder](../packages/builder/README.md),
[navegador](../packages/navegador/README.md) e
[vscode](../packages/vscode/README.md) — rodando no **Cloudflare, no
plano free**. Um backend só em vez de cada peça ter o seu.

Ele não é o motor de nada: o motor é o sistema de build do projeto
do usuário (Nitro, Turbo, Vite...), e o briefingjs é a extensão que
encaixa nele pra buildar Figma em vez de código. O servidor, se um
dia existir, é só processamento pesado fora da máquina — nunca um
build paralelo por fora.

**Por hora não precisamos dele.** O foco do projeto é o builder, que
roda local na máquina do usuário. Esta pasta existe pra deixar o
lugar reservado e o papel definido — não pra começar a codar antes
da hora.

## Por que um servidor, um dia

O Figma roda no navegador, podendo rodar em PC fraco, e o mesmo vale
pra extensão de navegador: o processamento pesado não pode depender
da máquina do usuário e o rolê precisa funcionar igual pra todo
mundo. Quando alguma peça esbarrar nisso, o servidor concentra:

- **Conversão pesada** que o cliente não aguenta — projeto grande,
  captura de muitas rotas, encode do `.fig`.
- **Captura de URL** pro plugin importar página sem o usuário ter o
  site aberto (com a ressalva de que Workers não roda navegador de
  verdade: ou Browser Rendering, ou a captura acontece no cliente e
  o servidor só converte).
- **Conta, licença e sincronização**, se o briefing virar produto
  vendido em vez de open source. Teria que ter muito usuário pra
  sair do plano free do Cloudflare.

## O que ele não é

- **Não é pré-requisito**: plugin, builder e extensões funcionam sem
  servidor — offline, custo zero e com o código do usuário sem sair
  da máquina dele. Nenhum concorrente exige backend pra funcionar, e
  privacidade é argumento: ninguém quer mandar o frontend inteiro
  pra um servidor desconhecido sem motivo.
- **Não é um segundo motor**: quando entrar, ele chama o mesmo motor
  de conversão compartilhado pelas peças. Nada é reescrito; o
  servidor é só mais uma porta de entrada, a quinta.
- **Não decide a arquitetura agora**: desenhar as peças pensando
  "um dia tem servidor" é o suficiente. Construir servidor antes de
  ter o builder pronto é gastar chakra à toa.

## Como vai funcionar (desenho)

Workers no Cloudflare recebendo o modelo intermediário (ou a captura
bruta) das peças e devolvendo o resultado convertido — bundle pro
plugin importar, `.fig` pronto, código gerado. Sem estado quando der
pra ser sem estado; KV/R2 só se conta e sincronização entrarem no
jogo. Deploy pelo CI que já existe: tag `v*` publica no Cloudflare
quando o secret `CLOUDFLARE_API_TOKEN` estiver configurado e houver
`wrangler` nesta pasta; local, `scons deploy`.

## Estado

Pasta reservada, sem código — de propósito. O CI e o SConstruct já
sabem lidar com ela vazia (reporta e pula). Ela acorda quando o
builder estiver de pé e alguma peça provar que precisa de
processamento fora da máquina do usuário, ou quando a decisão de
vender exigir conta e licença.
