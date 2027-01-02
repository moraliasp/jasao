// O campo único da barra aceita texto e filtro jq. Aqui, sem DOM (testado com `node --test`): quando
// o que foi digitado é um filtro, e como contar de onde vieram os resultados dele.

const FUNCOES =
  "select|map|map_values|with_entries|to_entries|from_entries|group_by|sort_by|unique_by|min_by|max_by|unique|sort|add|del|has|test|match|capture|contains|startswith|endswith|any|all|paths|recurse|walk|limit|first|last|range|keys|keys_unsorted|length|flatten|tostring|tonumber|tojson|fromjson|type|not|empty|join|split|index";
const REGRAS = [
  /^\.(?:[A-Za-z_]|\[|")/, // .campo  .[0]  ."com espaço"
  /^\.\.\s*\|/, // ..|
  new RegExp(`^(?:${FUNCOES})\\s*\\(`), // select(
  /\|\s*\.(?:[A-Za-z_]|\[|")/, // … | .campo
  new RegExp(`(?:^|\\s)\\|\\s*(?:${FUNCOES})\\b`), // … | length
  /^\[\s*\.(?:[A-Za-z_]|\[|")/, // [.a, .b]
  /^\{\s*(?:\w+|"[^"]*")\s*:\s*[.$(]/, // {a: .b}
  /^\{\s*[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*\s*\}$/, // {nivel, total}
  /^def\s+\w+\s*[(:]/,
  /^(?:reduce|foreach)\s+\S+\s+as\s+\$/,
  /^if\s.+\sthen\s/,
];

/** `s` é claramente um filtro jq. Na dúvida, não: palavra solta (`keys`), `.`, `.5` e trecho de JSON
 * (`{"a":1}`) são texto a procurar. */
export const ehJq = (s: string): boolean => {
  const x = s.trim();
  return REGRAS.some((r) => r.test(x));
};

/** O arquivo de onde saiu um resultado: quantas linhas tem e a linha (base 0) de cada resultado. */
export interface Origem { total: number; linhas: Uint32Array }

/** Resposta do comando `origem`; `null` se não há origem conhecida. */
export function lerOrigem(b: ArrayBuffer): Origem | null {
  if (b.byteLength < 4) return null;
  const v = new DataView(b); // o Rust manda little-endian
  const linhas = new Uint32Array(b.byteLength / 4 - 1);
  for (let i = 0; i < linhas.length; i++) linhas[i] = v.getUint32(4 * (i + 1), true);
  return { total: v.getUint32(0, true), linhas };
}

/** O resultado que veio da linha `linha` (o primeiro) ou o mais próximo dela. */
export function maisPerto(linhas: Uint32Array, linha: number): number {
  let [a, b] = [0, linhas.length];
  while (a < b) {
    const m = (a + b) >> 1;
    if (linhas[m] < linha) a = m + 1;
    else b = m;
  }
  if (a === linhas.length) return a - 1;
  return a > 0 && linha - linhas[a - 1] < linhas[a] - linha ? a - 1 : a;
}

/** Onde os resultados estão no arquivo. Linhas em base 1, prontas para a frase. */
export type Lugar =
  | { tipo: "linhas"; linhas: number[] }
  | { tipo: "trecho"; de: number; ate: number }
  | { tipo: "todo"; menos: [number, number][] };

const POUCAS = 5;
/** Poucas linhas: quais são. Juntas em menos da metade do arquivo: o trecho. Senão, o arquivo todo,
 * menos os até dois vãos que destoam (3 vezes o esperado e 8% do arquivo). */
export function lugar({ total, linhas }: Origem): Lugar | null {
  if (!linhas.length) return null;
  const poucas = [...new Set(linhas.subarray(0, 1_000))];
  if (linhas.length <= 1_000 && poucas.length <= POUCAS) return { tipo: "linhas", linhas: poucas.map((l) => l + 1) };
  const [a, b] = [linhas[0], linhas[linhas.length - 1]];
  if (b - a + 1 < total / 2) return { tipo: "trecho", de: a + 1, ate: b + 1 };
  const minimo = Math.max(0.08 * total, (3 * total) / linhas.length);
  const vaos: [number, number][] = [];
  let antes = -1;
  for (let i = 0; i <= linhas.length; i++) {
    const l = i < linhas.length ? linhas[i] : total;
    if (l - antes - 1 >= minimo) vaos.push([antes + 2, l]);
    antes = l;
  }
  const maiores = vaos.sort((x, y) => y[1] - y[0] - (x[1] - x[0])).slice(0, 2);
  return { tipo: "todo", menos: maiores.sort((x, y) => x[0] - y[0]) };
}
