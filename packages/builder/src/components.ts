// Componentes por repetição de estrutura: subárvores com a mesma
// forma (tag + classes + forma dos filhos) aparecendo 2+ vezes
// viram um componente; cada ocorrência vira instância dele.

import type { Componente, No, Tela } from "./types.js";

function assinatura(no: No): string {
  const filhos = no.filhos.map(assinatura).join(",");
  return `${no.tag}.${[...no.classes].sort().join(".")}(${filhos})`;
}

function tamanho(no: No): number {
  return 1 + no.filhos.reduce((soma, f) => soma + tamanho(f), 0);
}

function nomeDoComponente(no: No, indice: number): string {
  if (no.biblioteca) return no.biblioteca.nome;
  const classe = no.classes.find((c) => !c.includes(":") && c.length > 2);
  if (classe) {
    return classe
      .split(/[-_]/)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join("");
  }
  return `${no.tag.charAt(0).toUpperCase() + no.tag.slice(1)}${indice + 1}`;
}

// Marca instâncias nas demais telas (outros tamanhos da mesma rota).
export function aplicarComponentes(
  telas: Tela[],
  componentes: Componente[],
): void {
  const porAssinatura = new Map(
    componentes.map((c) => [assinatura(c.modelo), c.id]),
  );
  const visitar = (no: No) => {
    const id = porAssinatura.get(assinatura(no));
    if (id && !no.componente) no.componente = id;
    for (const filho of no.filhos) visitar(filho);
  };
  for (const tela of telas) visitar(tela.raiz);
}

export function detectarComponentes(telas: Tela[]): Componente[] {
  const grupos = new Map<string, No[]>();
  const visitar = (no: No) => {
    if (tamanho(no) >= 3 && no.tag !== "body" && no.tag !== "html") {
      const chave = assinatura(no);
      const grupo = grupos.get(chave) ?? [];
      grupo.push(no);
      grupos.set(chave, grupo);
    }
    for (const filho of no.filhos) visitar(filho);
  };
  for (const tela of telas) visitar(tela.raiz);

  const componentes: Componente[] = [];
  const candidatos = [...grupos.values()]
    .filter((grupo) => grupo.length >= 2)
    .sort((a, b) => tamanho(b[0]) - tamanho(a[0]));

  // Maiores primeiro; subárvore já dentro de um componente não vira outro.
  const jaDentro = new Set<No>();
  const marcar = (no: No) => {
    jaDentro.add(no);
    for (const filho of no.filhos) marcar(filho);
  };
  for (const grupo of candidatos) {
    if (grupo.some((no) => jaDentro.has(no))) continue;
    const id = `componente-${componentes.length + 1}`;
    for (const no of grupo) {
      no.componente = id;
      for (const filho of no.filhos) marcar(filho);
    }
    componentes.push({
      id,
      nome: nomeDoComponente(grupo[0], componentes.length),
      ocorrencias: grupo.length,
      modelo: grupo[0],
    });
  }
  return componentes;
}
