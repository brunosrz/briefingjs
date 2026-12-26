// Componentes por repetição de estrutura: subárvores com a mesma
// forma (tag + classes + forma dos filhos) aparecendo 2+ vezes
// viram um componente; cada ocorrência vira instância dele.

import type { Componente, No, Tela } from "./types.js";

// Assinatura pela classe principal: classes extras (badge amber) são
// variante do mesmo componente, não outro componente.
function assinatura(no: No): string {
  // Repetição consecutiva colapsa: card com 1 badge e card com 2
  // badges são o mesmo componente. Pseudo-elemento não define forma.
  const formas: string[] = [];
  for (const filho of no.filhos) {
    if (filho.tag === "::before" || filho.tag === "::after") continue;
    const forma = assinatura(filho);
    if (formas.at(-1) !== forma) formas.push(forma);
  }
  return `${no.tag}.${no.classes[0] ?? ""}(${formas.join(",")})`;
}

function classesDaArvore(no: No, saida = new Set<string>()): Set<string> {
  for (const c of no.classes) saida.add(c);
  for (const f of no.filhos) classesDaArvore(f, saida);
  return saida;
}

function tamanho(no: No): number {
  return 1 + no.filhos.reduce((soma, f) => soma + tamanho(f), 0);
}

const NOME_POR_TAG: Record<string, string> = {
  a: "Link",
  tr: "LinhaTabela",
  label: "Campo",
  details: "AccordionItem",
  g: "GrafoNo",
};

function nomeDoComponente(no: No, indice: number): string {
  if (no.biblioteca) return no.biblioteca.nome;
  // Classe manda no nome (a.btn é Btn, não Link); tag é reserva
  // pra quem não tem classe (tr, label, details).
  const classe = no.classes[0];
  if (classe) {
    return classe
      .split(/[-_]/)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join("");
  }
  const porTag = NOME_POR_TAG[no.tag];
  if (porTag) return porTag;
  void indice;
  return no.tag.charAt(0).toUpperCase() + no.tag.slice(1);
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
    .filter((grupo): grupo is [No, ...No[]] => grupo.length >= 2)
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
    let nome = nomeDoComponente(grupo[0], componentes.length);
    if (componentes.some((c) => c.nome === nome)) {
      const repetidos = componentes.filter((c) =>
        c.nome.startsWith(nome),
      ).length;
      nome = `${nome}${repetidos + 1}`;
    }
    const doModelo = classesDaArvore(grupo[0]);
    const variantes = new Set<string>();
    for (const no of grupo)
      for (const c of classesDaArvore(no))
        if (!doModelo.has(c)) variantes.add(c);
    componentes.push({
      id,
      nome,
      ocorrencias: grupo.length,
      ...(variantes.size ? { variantes: [...variantes].sort() } : {}),
      modelo: grupo[0],
    });
  }
  return componentes;
}
