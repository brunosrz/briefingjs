# lab

Aplicações de referência organizadas por stack. `html` e `tanstack`
são os labs com site; as demais pastas registram experimentos e
implementações em diferentes estágios. O plano está em
[`../docs/STACKS-DE-TESTE.md`](../docs/STACKS-DE-TESTE.md).

- [TanStack (Vectora)](tanstack/README.md)
- [vinext](vinext/README.md)
- [Remix](remix/README.md)
- [Vue + Nuxt](vue-nuxt/README.md)
- [Svelte + SvelteKit](svelte/README.md)
- [Angular](angular/README.md)
- [Astro](astro/README.md)
- [Solid](solid/README.md)
- [Qwik](qwik/README.md)
- [HTML](html/README.md)

Use `scons dev --<lab>` para iniciar um lab suportado pelo alvo `dev`.
Use `scons build-check --<lab>` para verificar um lab. A comparação
cruzada HTML × TanStack ocorre quando ambos são verificados juntos.
