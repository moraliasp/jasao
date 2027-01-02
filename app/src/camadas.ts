// Geometria da coluna de solo: das contagens por faixa (`nucleo::regua::camadas`) aos caminhos do
// SVG, às réguas de linha e aos grupos de linhas quebradas. Sem DOM, para testar.

/** Contagem de cada cor (neutro, 1 a 4, outros) numa faixa de registros vizinhos. */
export type Faixa = number[];
/** [faixa, quantas, primeiro registro] */
export type Marca = [number, number, number];

const CORES = 6;
/** Registros por faixa: menos que isto e a mistura vira ruído. */
const POR_FAIXA = 12;
const MAX_FAIXAS = 72;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Arquivo curto mostra um registro por faixa, em estratos; o resto, a mistura de cada trecho. */
export const emEstratos = (registros: number) => registros <= MAX_FAIXAS;
export const quantasFaixas = (registros: number) =>
  emEstratos(registros) ? registros : Math.min(MAX_FAIXAS, Math.floor(registros / POR_FAIXA));

/** Ordem de empilhar, da esquerda para a direita: as cores por frequência, outros, neutro. */
export const ORDEM = [1, 2, 3, 4, 5, 0];

/** Proporção acumulada à direita de cada cor de `ORDEM`, suavizada com as faixas vizinhas.
 * Faixa sem registro válido repete a de cima (o corte da quebrada já conta o que houve). */
export function bordas(faixas: Faixa[]): number[][] {
  let anterior: number[] | null = null;
  const proporcoes = faixas.map((_, i) => {
    const soma = new Array<number>(CORES).fill(0);
    for (const f of faixas.slice(Math.max(0, i - 1), i + 2)) f.forEach((n, c) => (soma[c] += n));
    const total = soma.reduce((a, b) => a + b, 0);
    if (!total) return anterior;
    return (anterior = soma.map((n) => n / total));
  });
  const primeira = proporcoes.find((p) => p) ?? [1, 0, 0, 0, 0, 0];
  return proporcoes.map((p) => {
    let x = 0;
    return ORDEM.map((c) => (x += (p ?? primeira)[c]));
  });
}

/** Um caminho fechado por cor presente: a borda direita desce em curva de faixa em faixa. */
export function misturas(faixas: Faixa[], largura: number, altura: number): { cor: number; d: string }[] {
  const b = bordas(faixas);
  if (!b.length) return [];
  const passo = altura / b.length;
  const meio = (i: number) => (i + 0.5) * passo;
  const lado = (k: number) => b.map((f) => (k < 0 ? 0 : f[k] * largura));
  return ORDEM.flatMap((cor, k) => {
    const [e, d] = [lado(k - 1), lado(k)];
    if (!d.some((x, i) => x - e[i] > 0.01)) return [];
    let s = `M${r1(e[0])} 0H${r1(d[0])}V${r1(meio(0))}`;
    for (let i = 1; i < d.length; i++) {
      const m = r1((meio(i - 1) + meio(i)) / 2);
      s += `C${r1(d[i - 1])} ${m} ${r1(d[i])} ${m} ${r1(d[i])} ${r1(meio(i))}`;
    }
    s += `V${r1(altura)}H${r1(e[e.length - 1])}V${r1(meio(e.length - 1))}`;
    for (let i = e.length - 2; i >= 0; i--) {
      const m = r1((meio(i) + meio(i + 1)) / 2);
      s += `C${r1(e[i + 1])} ${m} ${r1(e[i])} ${m} ${r1(e[i])} ${r1(meio(i))}`;
    }
    return [{ cor, d: `${s}Z` }];
  });
}

/** Trechos seguidos da mesma cor, para o arquivo curto: [cor, de, até) em registros. Faixa sem
 * registro válido acompanha a de cima. */
export function estratos(faixas: Faixa[]): [number, number, number][] {
  const saida: [number, number, number][] = [];
  faixas.forEach((f, i) => {
    const achada = f.findIndex((n) => n > 0);
    const ult = saida[saida.length - 1];
    if (ult && (achada < 0 || ult[0] === achada)) ult[2] = i + 1;
    else saida.push([Math.max(0, achada), i, i + 1]);
  });
  return saida;
}

/** Linhas (base 1) da régua à esquerda: as pontas e múltiplos redondos entre elas. */
export function graduacao(n: number, altura: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [1];
  const bruto = n / Math.max(1, Math.min(6, altura / 60));
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * base).find((p) => p >= bruto && Number.isInteger(p)) ?? Math.ceil(bruto));
  const folga = (n * 18) / Math.max(1, altura); // um rótulo não encosta no outro
  const meio: number[] = [];
  for (let l = passo; l < n; l += passo) if (l - 1 > folga && n - l > folga) meio.push(l);
  return [1, ...meio, n];
}

export interface Grupo { y: number; quantas: number; primeiro: number }

/** Quebradas a menos de `perto` px uma da outra viram um rótulo só. */
export function agrupar(marcas: Marca[], registros: number, altura: number, perto: number): Grupo[] {
  const grupos: Grupo[] = [];
  for (const [, quantas, primeiro] of marcas) {
    const y = ((primeiro + 0.5) / Math.max(1, registros)) * altura;
    const ult = grupos[grupos.length - 1];
    if (ult && y - ult.y < perto) ult.quantas += quantas;
    else grupos.push({ y, quantas, primeiro });
  }
  return grupos;
}

export interface Parte { nome: string | null; n: number; linha: number; byte: number; bytes: number }
export interface Partes { partes: Parte[]; resto: number }

/** Altura de cada parte de um JSON único. `cor` 1 a 4 em rodízio; grupo de chaves pequenas fica 0.
 * `falta` é o trecho depois da quebra. */
export function empilhar(p: Partes, altura: number): { parte: Parte; cor: number; y: number; h: number; pct: number }[] {
  const total = p.partes.reduce((s, x) => s + x.bytes, 0) + p.resto;
  let y = 0;
  let i = 0;
  return p.partes.map((parte) => {
    const h = (parte.bytes / Math.max(1, total)) * altura;
    const item = { parte, cor: parte.nome === null ? 0 : (i++ % 4) + 1, y, h, pct: (parte.bytes / Math.max(1, total)) * 100 };
    y += h;
    return item;
  });
}
