# Plano: parser gera as páginas, navegador só mede, sessão de verdade

Origem: Vectora capturado em 30/12/2026 — 126 telas, todas de
login/criar conta. Bruno logado, usuário salvo em `~/.vectora-dev`,
e mesmo assim nenhuma página real. Dois problemas, um plano.

## Problema 1 — captura sem backend, sem sessão

A sessão do Vectora é cookie httpOnly (`vectora_access`/
`vectora_refresh`) emitido pelo backend; no `vite dev` o proxy
manda `/auth/*` e as APIs pra `http://127.0.0.1:8080`. O
briefingjs serve o artefato do motor num servidor temporário
próprio, sem proxy: `/auth/refresh` bate no vazio, 401, e toda
rota cai na tela de login. As 126 capturas são variações da
mesma tela.

## Problema 2 — página dependendo do navegador

Mesmo sem login, era pra gerar todas as páginas: o briefingjs
tem parser e acesso ao código-fonte. Rota, componente, classe,
token e texto são fatos do código. Hoje a emissão depende da
captura do navegador pra existir — se o navegador só enxerga
login, o produto só enxerga login. Isso inverte a arquitetura:
navegador é instrumento de medição (geometria, gabarito,
determinismo), nunca fonte da existência da página.

## Princípio

**Parser gera, navegador mede.** A página nasce do código;
a captura confere e corrige geometria. Sem sessão, sem
backend, sem navegador, o export ainda sai — com limitação
nomeada do que não foi medido, nunca com tela de login
fingindo ser a página.

## Frentes

### 1. Páginas a partir do parser (sem navegador)

- Inventário completo do código: rotas (file-based e declaradas),
  componentes por rota, classes/utilitários, tokens pelo nome,
  textos e chaves de idioma.
- Emissão a partir desse inventário: componente e variante
  primeiro, página por rota com instâncias, como o modelo
  vigente já manda — só que a fonte é o parser, não a captura.
- Guard de rota (auth) é fato do código: página atrás de login
  entra no export marcada como autenticada, não some nem vira
  tela de login.
- Estado que só existe em runtime (dado do usuário, lista
  carregada) entra como placeholder nomeado do componente,
  limitação declarada — nunca inventado.

### 2. Navegador como medição

- Captura continua: gabarito, geometria real, determinismo,
  screenshot por tela no export.
- Divergência código × medição tem dono por categoria:
  existência/estrutura/texto/token = código; geometria/
  quebra de linha/overflow = medição.
- Sem captura (sem sessão, sem backend), emissão segue do
  parser com limitação nomeada por tela não medida.

### 3. Operar dentro do fluxo natural do app

A promessa sempre foi: o fluxo de build segue o original e o
briefingjs se une a ele — é daí que vêm as integrações com
libs e frameworks. Servidor temporário próprio servindo o
artefato por fora quebra essa promessa: perde proxy, sessão,
middleware e tudo que o fluxo natural já resolve.

- Captura roda contra o fluxo do próprio app: o servidor que
  o projeto já usa (dev server do motor, ou o backend servindo
  o frontend), com o proxy e a sessão que ele já tem. No
  Vectora, isso é o backend em `127.0.0.1:8080` com o usuário
  de `~/.vectora-dev` — a sessão vale porque é o fluxo real,
  não porque o briefingjs imitou o proxy.
- O encaixe por motor declara como entrar no fluxo (comando,
  endereço, como saber que subiu); briefingjs não reimplementa
  proxy, cookie nem auth de nenhum framework.
- Sessão é a do app: logado no fluxo natural, captura mede a
  página real; deslogado, frente 1 garante o export do parser
  e a limitação diz o que faltou medir. Credencial nunca entra
  no `briefingjs.json` versionado.

## Ordem

1. Inventário do parser virando fonte da emissão (frente 1) —
   é o que destrava página sem login.
2. Fluxo natural do app (frente 3) — captura dentro do
   servidor/proxy/sessão que o projeto já usa.
3. Reconciliação código × medição com dono por categoria
   (frente 2) fechando o ciclo.

## Critério de pronto

Rodar no Vectora sem backend no ar: export com todas as
páginas do código, limitações nomeadas, zero tela de login
disfarçada. Rodar com backend e sessão: mesmas páginas,
geometria medida, screenshots das telas reais.
