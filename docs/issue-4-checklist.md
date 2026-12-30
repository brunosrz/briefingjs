# Issue #4 — checklist da reconstrução

Este checklist acompanha o desenho e não afirma implementação. A issue permanece aberta até as provas aplicáveis, incluindo Figma real.

- [ ] Detectar projeto, stack, rotas, tema e idioma por contratos e evidências.
- [ ] Integrar builders sem alterar o build normal e sem dependência permanente no projeto analisado.
- [ ] Analisar módulos, componentes, primitivas visuais, composição e usos a partir do código.
- [ ] Descobrir eventos, ações, estados, tema, idioma e navegação com proveniência.
- [ ] Correlacionar definições e ocorrências, inclusive fragmentos, ausência de DOM, portais e hidratação.
- [ ] Medir estados e viewports no Chromium, sem delegar a ele a identidade estrutural.
- [ ] Planejar componentes do menor para o maior e instanciá-los em seus usos.
- [ ] Planejar variáveis, modos, variantes, ações e animações com timing comprovado.
- [ ] Produzir uma página por rota e três frames por página.
- [ ] Validar gates obrigatórios e registrar limitações localizadas.
- [ ] Emitir pelo único caminho e manter mapa código → modelo → plano → nó.
- [ ] Decodificar e comparar o arquivo, incluindo segurança e mutações de gate.
- [ ] Provar a emissão do head no Figma real, clicando tema, idioma, abas e navegação.
- [ ] Avaliar fidelidade dos frames e animações separadamente.

Rotas concretas disponíveis entram na exportação. As que dependem de dados externos ausentes ficam declaradas. O retorno Figma → código é direção futura.
