# Changelog

## Não lançado — 2026-12-26

- Documentação do repo refeita pro conceito fechado: briefingjs é uma
  extensão pros sistemas de build (Nitro, Turbo, Vite e demais
  motores) — aproveita os mesmos processos do build e, em vez de
  buildar código, builda Figma. Sem mudança de código nesta entrada.

## 1.0.0 — 2026-12-25

- Scanner do frontend: theme (dark/light), componentes, telas e grafo de dependências em ordem topológica.
- Plugin com painel de importação, validação do bundle, progresso e seleção de tamanhos de tela (mobile, tablet, laptop, widescreen).
- Componentes `ui/*` literais do Tailwind, com variantes e Layout automático.
- Registro único de componentes: telas e componentes usam instâncias, sem duplicação.
