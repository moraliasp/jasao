// As três áreas do app e as vistas de cada uma (sem DOM nem Tauri; testada em tests/areas.test.ts).

/** Ordem das áreas e, dentro delas, das vistas: a mesma da tela e das setas do teclado. */
export const AREAS = {
  relatorio: ["resumo", "estrutura", "exportar"],
  registros: ["tabela", "arvore", "texto"],
  comparar: ["diff"],
} as const;
export type Area = keyof typeof AREAS;
export type Modo = (typeof AREAS)[Area][number];
/** Última vista usada em cada área, por aba de arquivo. */
export type Ultimas = Partial<Record<Area, Modo>>;

export const ORDEM = Object.keys(AREAS) as Area[];
export const areaDe = (m: Modo): Area => ORDEM.find((a) => (AREAS[a] as readonly Modo[]).includes(m))!;

/** Vista que a área abre: a última usada nela; senão a sugerida, se for dela; senão a primeira. */
export function vistaDa(area: Area, ultimas: Ultimas, sugerida: Modo): Modo {
  return ultimas[area] ?? (areaDe(sugerida) === area ? sugerida : AREAS[area][0]);
}

/** Item focado por uma tecla num grupo de abas; `null` se a tecla não anda. As setas dão a volta. */
export function andar<T>(itens: readonly T[], atual: T, tecla: string): T | null {
  const i = itens.indexOf(atual);
  const n = itens.length;
  const para = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[tecla];
  return para === undefined ? null : itens[para];
}
