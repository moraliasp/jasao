// Capítulo de um formato: transforma os achados de `nucleo::capitulo` em frases e acha a linha de um
// campo no schema. Lógica pura, sem DOM. Como no relatório, os números vêm contados do núcleo.
import type { Campo, Documento, Frase, Lista, Prova, Relatorio, Secao } from "./relatorio.ts";
import { com, dado, f, inicio, maiuscula, muitos, nomeCampo, par, valorLido } from "./relatorio.ts";
import type { TextosRelatorio } from "./relatorioTextos.ts";

export type Saida = "zod" | "schema" | "ts";
export const SAIDAS: [Saida, string][] = [["zod", "Zod"], ["schema", "JSON Schema"], ["ts", "TypeScript"]];

export type CampoDoFormato = Campo & {
  exclusivo: boolean; regular: boolean; tipo: string | null; inteiro: boolean;
  extremos: [string, string] | null; valores: [string, number][];
};

/** Mesmo formato que `nucleo::capitulo::Capitulo`. */
export interface Capitulo extends Pick<Relatorio, "segredos" | "tipos_mistos" | "numeros_como_texto" | "datas_fora_iso" | "quase_sempre" | "nulos"> {
  valor: string;
  registros: number;
  campos: CampoDoFormato[];
  campos_mais: number;
  codigo: Record<Saida, string>;
  conferencia: { passam: number; falham: number; recusados: number };
}

/** Campos nomeados numa frase; os outros viram "mais N" e continuam no schema. */
const MAX_NOMES = 6;

export const provaDoFormato = (r: Relatorio, valor: string): Prova =>
  ({ tipo: "valor", indice: r.indice_formato!, valor: JSON.stringify(valor) });

interface No { properties?: Record<string, No>; required?: string[]; additionalProperties?: unknown; anyOf?: unknown }
/** Nenhum campo opcional fora de listas: todo registro tem as mesmas chaves. */
function mesmosCampos(n: No): boolean {
  if (n.anyOf || n.additionalProperties) return false;
  const ps = Object.entries(n.properties ?? {});
  return ps.every(([k, v]) => n.required?.includes(k) && mesmosCampos(v));
}

export function montarCapitulo(r: Relatorio, c: Capitulo, T: TextosRelatorio): Documento {
  const C = T.capitulo;
  const campo = (x: Campo, prova: Prova = { tipo: "tem", indice: x.indice }) => dado(nomeCampo(x.caminho), prova);
  const de = (x: Campo) => c.campos.find((y) => y.indice === x.indice);
  const lista = <X>(l: Lista<X>, um: (x: X) => Frase) => l.itens.map(um).concat(l.mais ? [T.eMaisCampos(l.mais)] : []);

  const cuidados: Frase[] = [
    ...r.problemas.filter((p) => p.formato === c.valor).map((p) =>
      f`${com({ tipo: "valor", indice: p.indice, valor: p.valor }, T.problema(p.n, c.registros, par(p)))}.`),
    ...(c.segredos.itens.length ? [T.segredo(...muitos(c.segredos, campo, T))] : []),
    ...lista(c.tipos_mistos, (m) => T.misto(campo(m, { tipo: "tipos", indice: m.indice, principal: m.tipos[0][0] }), m.tipos)),
    ...lista(c.numeros_como_texto, (x) => C.numeroTexto(campo(x), de(x)?.extremos?.map((y) => dado(y)) ?? null)),
    ...lista(c.datas_fora_iso, (x) => T.dataFora([campo(x)], 1)),
    ...lista(c.quase_sempre, (x) => T.falta(campo(x, { tipo: "falta", indice: x.indice, formato: c.valor }), x.falta, x.de, x.topo, x.formato === null ? null : dado(x.formato))),
    ...lista(c.nulos, (x) => C.nulo(campo(x, { tipo: "valor", indice: x.indice, valor: "null" }), x.n, de(x)?.extremos?.map((y) => dado(y)) ?? null)),
  ];

  const ditos = new Set([c.segredos, c.tipos_mistos, c.numeros_como_texto, c.datas_fora_iso, c.quase_sempre, c.nulos]
    .flatMap((l) => (l.itens as Campo[]).map((x) => x.indice)));
  // "30 registros têm ok false" já diz tudo de um booleano.
  for (const p of r.problemas) if (p.formato === c.valor && de(p)?.tipo === "booleano") ditos.add(p.indice);
  // Num registro só, "sempre" não quer dizer nada: o próprio registro está ao lado.
  const resto = c.registros > 1 ? c.campos.filter((x) => !ditos.has(x.indice)) : [];
  const regulares: Frase[] = [];
  const textos: CampoDoFormato[] = [];
  for (const x of resto.filter((y) => y.regular)) {
    if (x.extremos) regulares.push(x.extremos[0] === x.extremos[1] ? C.sempre(campo(x), dado(x.extremos[0])) : C.numero(campo(x), x.inteiro, dado(x.extremos[0]), dado(x.extremos[1])));
    else if (x.valores.length === 1) regulares.push(C.sempre(campo(x), dado(valorLido(x.valores[0][0]))));
    else if (x.valores.length) regulares.push(C.opcoes(campo(x), x.valores.map(([v, n]) => [dado(valorLido(v)), n])));
    else textos.push(x);
  }
  const varios = (xs: CampoDoFormato[]) =>
    muitos({ itens: xs.slice(0, MAX_NOMES), mais: Math.max(0, xs.length - MAX_NOMES) }, campo, T);
  if (textos.length) regulares.push(C.textos(...varios(textos)));
  const soltos = resto.filter((x) => !x.regular);

  const secoes: Secao[] = [];
  const secao = (titulo: string, frases: Frase[]) => { if (frases.length) secoes.push({ titulo, frases: frases.map(maiuscula) }); };
  secao(C.cuidados(cuidados.length), cuidados);
  secao(C.opcionais, soltos.length ? [C.soltos(...varios(soltos))] : []);
  if (c.campos_mais && resto.length) regulares.push(C.camposMais(c.campos_mais));
  secao(secoes.length ? C.restante : C.campos, regulares);

  const t = r.trechos.find((x) => x.formato === c.valor);
  const onde = t && com({ tipo: "faixa", ...t.faixa }, T.entre(r.unidade, t.faixa.ini + 1, t.faixa.fim + 1));
  const abertura = inicio(provaDoFormato(r, c.valor), C.abertura(c.registros, r.registros));
  return {
    manchete: C.manchete(dado(c.valor), c.registros, mesmosCampos(JSON.parse(c.codigo.schema) as No)),
    abertura: t ? f`${abertura} ${C.trecho(onde!, t.n, t.faixa.fim - t.faixa.ini + 1, r.unidade)}` : abertura,
    secoes,
  };
}

/** `.a["b c"][].d` → `["a", "b c", "d"]`: no schema, a lista não muda o nome do campo. */
export function segmentos(caminho: string): string[] {
  const saida: string[] = [];
  for (const m of caminho.matchAll(/\[("(?:[^"\\]|\\.)*")\]|\[\]|\.?([^.[]+)/g)) {
    if (m[1]) saida.push(JSON.parse(m[1]) as string);
    else if (m[2]) saida.push(m[2]);
  }
  return saida;
}

const NIVEIS = ["", "properties", "items", "additionalProperties", "anyOf"];
/** Chaves aninhadas de um JSON Schema até o campo: tira `properties`, `items` e afins. */
function camposDoSchema(pilha: string[]): string[] | null {
  const saida: string[] = [];
  let nome = false; // a chave da vez é nome de campo
  for (const [i, k] of pilha.entries()) {
    nome = i > 0 && !nome && pilha[i - 1] === "properties";
    if (nome) saida.push(k);
    else if (!NIVEIS.includes(k)) return null;
  }
  return nome ? saida : null;
}

/** Linhas do código que descrevem o campo: `[primeira, última]`, ou `null` se ele não aparece da
 * linha `de` em diante. */
export function linhasDoCampo(codigo: string, saida: Saida, caminho: string, de = 0): [number, number] | null {
  const quer = JSON.stringify(segmentos(caminho));
  const linhas = codigo.split("\n");
  const pilha: string[] = [];
  for (const [i, l] of linhas.entries()) {
    const nivel = (l.length - l.trimStart().length) / 2;
    if (!nivel) continue;
    const m = /^\s*(?:("(?:[^"\\]|\\.)*")|([\p{L}_$][\p{L}\p{N}_$]*))\??:/u.exec(l);
    if (!m && /^\s*[\]})]/.test(l)) continue;
    pilha.length = Math.min(pilha.length, nivel - 1);
    while (pilha.length < nivel - 1) pilha.push("");
    pilha.push(m ? (m[1] ? (JSON.parse(m[1]) as string) : m[2]) : "");
    const campos = saida === "schema" ? camposDoSchema(pilha) : m ? pilha.filter((x) => x) : null;
    if (i < de || JSON.stringify(campos) !== quer) continue;
    // Bloco aberto nesta linha vai até o fechamento com o mesmo recuo.
    if (!/[[{(]$/.test(l)) return [i, i];
    const fim = linhas.findIndex((y, k) => k > i && y.length - y.trimStart().length === nivel * 2);
    return [i, fim < 0 ? i : fim];
  }
  return null;
}
