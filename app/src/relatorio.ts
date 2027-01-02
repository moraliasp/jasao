// Relatório de abertura: transforma os achados do núcleo (`nucleo::relatorio`) em frases. Lógica
// pura, sem DOM, para rodar com `node --test`. Aqui só se escolhe qual frase cabe; o texto de cada
// uma está em `relatorioTextos.ts`. Nenhum número nasce aqui: todos vêm contados do núcleo.
import type { Capitulo } from "./capitulo.ts";
import type { TextosRelatorio } from "./relatorioTextos.ts";
import { semInvisiveis } from "./texto.ts";

export interface Lista<T> { itens: T[]; mais: number }
export interface Faixa { ini: number; fim: number }
export interface Concentracao { faixa: Faixa; n: number; de: number }
export interface Campo { caminho: string; indice: number }

/** Mesmo formato que `nucleo::relatorio::Relatorio`. Linhas em base 0. */
export interface Relatorio {
  unidade: "linha" | "registro" | "documento";
  total: number;
  registros: number;
  quebradas: { n: number; linhas: { linha: number; coluna: number; motivo: string }[]; motivos: [string, number][] };
  vazias: number;
  primeira_vazia: number | null;
  campo_formato: string | null;
  indice_formato: number | null;
  formatos: { valor: string; registros: number; linha: number | null }[];
  formatos_mais: number;
  problemas: (Campo & {
    valor: string; n: number; linha: number; formato: string | null;
    juntos: (Campo & { valor: string })[]; sem: Faixa | null; trecho: Concentracao | null;
  })[];
  trechos: ({ formato: string } & Concentracao)[];
  segredos: Lista<Campo & { n: number }>;
  tipos_mistos: Lista<Campo & { tipos: [string, number, number | null][] }>;
  numeros_como_texto: Lista<Campo & { n: number }>;
  datas_fora_iso: Lista<Campo & { n: number }>;
  quase_sempre: Lista<Campo & { formato: string | null; topo: boolean; falta: number; de: number }>;
  nulos: Lista<Campo & { n: number; de: number; linha: number | null }>;
  partes: { chave: string; bytes: number; de: number }[];
  partes_mais: number;
}

/** O que o trecho sublinhado abre à direita. É a `nucleo::prova::Pergunta`, mandada como está;
 * `vazia` só interessa à tela: a linha no meio da faixa. */
export type Prova =
  | { tipo: "quebradas"; linhas: [number, number][] }
  | { tipo: "valor"; indice: number; valor: string }
  | { tipo: "tem"; indice: number }
  | { tipo: "falta"; indice: number; formato: string | null }
  | { tipo: "tipos"; indice: number; principal: string }
  | { tipo: "faixa"; ini: number; fim: number; vazia?: number }
  | { tipo: "parte"; chave: string };

/** Pedaço de frase. `dado` marca texto que veio do arquivo: quem desenha escapa e usa a mono. */
export interface Parte { texto: string; dado?: true; prova?: Prova }
export type Frase = Parte[];
type Pedaco = string | Parte | Frase;

/** Junta literais e pedaços numa frase: `` f`O campo ${campo} falta` ``. */
export function f(textos: TemplateStringsArray, ...ps: Pedaco[]): Frase {
  const saida: Frase = [];
  const por = (p: Pedaco) => {
    if (Array.isArray(p)) p.forEach(por);
    else if (typeof p !== "string") saida.push(p);
    else if (p) {
      const fim = saida[saida.length - 1];
      // Literal colado em literal vira um pedaço só.
      if (fim && !fim.dado && !fim.prova) saida[saida.length - 1] = { texto: fim.texto + p };
      else saida.push({ texto: p });
    }
  };
  textos.forEach((x, i) => { por(x); if (i < ps.length) por(ps[i]); });
  return saida;
}

/** A frase inteira abre a prova `p`. */
export const com = (p: Prova, frase: Frase): Frase => frase.map((x) => ({ ...x, prova: p }));
/** Só o começo da frase, até a primeira pausa, abre a prova `p`: link curto se acha melhor. */
export function inicio(p: Prova, frase: Frase): Frase {
  const [a, ...resto] = frase;
  const fim = a.texto.search(/[,:.](\s|$)/);
  return fim < 0 ? com(p, frase) : f`${{ texto: a.texto.slice(0, fim), prova: p }}${a.texto.slice(fim)}${resto}`;
}
export const dado = (texto: string, prova?: Prova): Parte => (prova ? { texto, dado: true, prova } : { texto, dado: true });

/** `.a.b` → `a.b`. */
export const nomeCampo = (caminho: string) => caminho.replace(/^\.(?=.)/, "");

/** Valor cru (`"erro"`, `501`) como se lê. */
export function valorLido(cru: string): string {
  if (!cru.startsWith('"')) return cru;
  try { return String(JSON.parse(cru)); } catch { return cru; }
}

/** "a, b e c". */
export function enumerar(xs: Pedaco[], e: string): Frase {
  return xs.reduce<Frase>((a, x, i) => (i === 0 ? f`${x}` : i === xs.length - 1 ? f`${a} ${e} ${x}` : f`${a}, ${x}`), []);
}

export const maiuscula = (x: Frase): Frase =>
  x.length && !x[0].dado ? [{ ...x[0], texto: x[0].texto.charAt(0).toUpperCase() + x[0].texto.slice(1) }, ...x.slice(1)] : x;

/** Frase como texto puro (título da janela, cópia, testes). */
export const emTexto = (x: Frase) => x.map((p) => (p.dado ? semInvisiveis(p.texto) : p.texto)).join("");

/** `nivel erro`. */
export const par = (c: Campo & { valor: string }) => f`${dado(nomeCampo(c.caminho))} ${dado(valorLido(c.valor))}`;

/** Os campos da lista numa frase só, e quantos são. */
export function muitos(l: Lista<Campo>, campo: (c: Campo) => Parte, T: TextosRelatorio): [Frase, number] {
  const cs: Pedaco[] = l.itens.map((c) => campo(c));
  if (l.mais) cs.push(T.outros(l.mais));
  return [enumerar(cs, T.e), l.itens.length + l.mais];
}

/** Um formato na lista "Os formatos". `valor` é como está na legenda da coluna. */
export interface LinhaFormato { nome: Parte; valor: string; n: string; pct: string; prova?: Prova }
/** `tabela`: a mesma informação das frases, para desenhar como lista. */
export interface Secao { titulo: string; frases: Frase[]; tabela?: { nota: Frase; linhas: LinhaFormato[]; mais: string } }
export interface Documento { manchete: Frase; abertura: Frase; secoes: Secao[] }

export function montar(r: Relatorio, nome: string, T: TextosRelatorio): Documento {
  const arquivo = dado(nome);
  const campo = (c: Campo, prova: Prova = { tipo: "tem", indice: c.indice }) => dado(nomeCampo(c.caminho), prova);
  const secoes: Secao[] = [];
  const secao = (titulo: string, frases: Frase[]) => { if (frases.length) secoes.push({ titulo, frases: frases.map(maiuscula) }); };
  const lista = <X>(l: Lista<X>, um: (x: X) => Frase) => l.itens.map(um).concat(l.mais ? [T.eMaisCampos(l.mais)] : []);
  const onde = (x: Faixa) => com({ tipo: "faixa", ...x }, T.entre(r.unidade, x.ini + 1, x.fim + 1));
  const q = r.quebradas;
  const qs: Prova = { tipo: "quebradas", linhas: q.linhas.map((x) => [x.linha, x.coluna]) };
  const formatos = r.formatos.length + r.formatos_mais;

  // Arquivo sem nenhum registro: a única coisa a dizer é por quê.
  if (!r.registros && r.unidade !== "registro") {
    if (!q.n) return { manchete: T.vazio(arquivo), abertura: T.vazioAbertura, secoes };
    const p = q.linhas[0];
    if (r.unidade === "documento")
      return { manchete: T.documentoQuebra(arquivo, p.linha + 1), abertura: T.porque({ texto: T.motivo(p.motivo), prova: qs }), secoes };
    secao(T.titulos.quebrado, [inicio(qs, T.motivos(q.n, q.motivos))]);
    return { manchete: T.nadaValido(arquivo), abertura: T.lidas(r.unidade, r.total), secoes };
  }

  // Manchete: o que o arquivo é, mais o achado mais grave.
  const p0 = r.problemas[0];
  const ehIsso = r.unidade === "documento" ? T.objeto(r.partes.length + r.partes_mais)
    : formatos > 1 ? T.mistura(formatos)
    : T.registros(r.registros);
  const manchete = q.n ? f`${arquivo} ${ehIsso} ${T.e} ${formatos > 1 && r.unidade === "linha" ? f`${T.tem} ` : ""}${T.temQuebradas(r.unidade, q.n)}`
    : !p0 ? f`${arquivo} ${ehIsso}`
    : formatos > 1 ? f`${arquivo} ${ehIsso} ${T.e} ${T.temProblema(p0.n, par(p0))}`
    : f`${arquivo} ${ehIsso}, ${T.sendoProblema(p0.n, r.registros, par(p0))}`;

  const quebrado: Frase[] = [];
  if (q.n && r.unidade !== "linha") quebrado.push(inicio(qs, T.listaQuebra(q.linhas[0].linha + 1, T.motivo(q.linhas[0].motivo), r.registros)));
  else if (q.n === 1) quebrado.push(inicio(qs, T.umaQuebrada(q.linhas[0].linha + 1, T.motivo(q.motivos[0][0]))));
  else if (q.n) quebrado.push(inicio(qs, T.motivos(q.n, q.motivos)));
  if (r.vazias === 1 && r.primeira_vazia !== null) {
    const v = r.primeira_vazia;
    quebrado.push(inicio({ tipo: "faixa", ini: Math.max(0, v - 1), fim: Math.min(r.total - 1, v + 1), vazia: v }, T.umaVazia(v + 1)));
  }
  else if (r.vazias) quebrado.push(T.vazias(r.vazias));
  secao(q.n ? T.titulos.quebrado : T.titulos.vazias, quebrado);

  const problemas = r.problemas.map((p) => {
    const prova: Prova = { tipo: "valor", indice: p.indice, valor: p.valor };
    let x = com(prova, T.problema(p.n, r.registros, par(p)));
    if (p.n === 1) return f`${x}, ${T.naPosicao(r.unidade, p.linha + 1)}.`;
    if (p.formato !== null) x = f`${x}, ${T.todosDoFormato(dado(p.formato))}`;
    if (p.juntos.length) x = f`${x}, ${T.todosCom(enumerar(p.juntos.map(par), T.e))}`;
    x = f`${x}.`;
    if (p.trecho) return f`${x} ${maiuscula(T.concentrados(p.trecho.n, p.trecho.de))} ${onde(p.trecho.faixa)}.`;
    return p.sem ? f`${x} ${T.nenhum} ${onde(p.sem)}.` : x;
  });
  const atencao = problemas.concat(
    r.trechos.map((t) => T.trecho(dado(t.formato), onde(t.faixa), t.n, t.faixa.fim - t.faixa.ini + 1, r.unidade)),
  );
  if (r.segredos.itens.length) atencao.push(T.segredo(...muitos(r.segredos, campo, T)));
  secao(T.titulos.atencao, atencao);

  secao(T.titulos.campos, [
    ...lista(r.tipos_mistos, (m) => T.misto(campo(m, { tipo: "tipos", indice: m.indice, principal: m.tipos[0][0] }), m.tipos)),
    ...lista(r.quase_sempre, (x) => T.falta(campo(x, { tipo: "falta", indice: x.indice, formato: x.formato }), x.falta, x.de, x.topo, x.formato === null ? null : dado(x.formato))),
    ...lista(r.nulos, (x) => T.nulo(campo(x, { tipo: "valor", indice: x.indice, valor: "null" }), x.n, x.de)),
    ...(r.numeros_como_texto.itens.length ? [T.numeroTexto(...muitos(r.numeros_como_texto, campo, T))] : []),
    ...(r.datas_fora_iso.itens.length ? [T.dataFora(...muitos(r.datas_fora_iso, campo, T))] : []),
  ]);

  if (formatos > 1 && r.campo_formato !== null) {
    const linhas = r.formatos.map((x): LinhaFormato => {
      const prova: Prova | undefined = r.indice_formato === null ? undefined
        : { tipo: "valor", indice: r.indice_formato, valor: JSON.stringify(x.valor) };
      return { nome: dado(x.valor, prova), valor: x.valor, n: T.fmt(x.registros), pct: x.registros * 100 < r.registros ? "<1%" : T.pct(x.registros / Math.max(1, r.registros)), prova };
    });
    const fs: Pedaco[] = linhas.map((x) => f`${x.nome} (${x.n})`);
    if (r.formatos_mais) fs.push(T.outros(r.formatos_mais));
    secao(T.titulos.formatos, [T.separa(dado(nomeCampo(r.campo_formato)), formatos, enumerar(fs, T.e))]);
    secoes[secoes.length - 1].tabela = {
      nota: T.separados(dado(nomeCampo(r.campo_formato))), linhas, mais: r.formatos_mais ? T.outros(r.formatos_mais) : "",
    };
  }
  // Uma parte só não diz nada, e a fatia de cada uma só importa nas maiores.
  if (r.partes.length > 1) {
    const ps = r.partes.slice(0, 3).map((x) =>
      f`${dado(x.chave, { tipo: "parte", chave: x.chave })} (${T.pct(x.bytes / Math.max(1, x.de))})`);
    secao(T.titulos.partes, [T.maiores(enumerar(ps, T.e), r.partes.length + r.partes_mais > 3)]);
  }
  const abertura = r.unidade === "documento" ? T.documentoLido : q.n && r.unidade === "registro" ? T.listaCortada : T.lidas(r.unidade, r.total);
  const limpo = !secoes.some((x) => x.titulo !== T.titulos.formatos && x.titulo !== T.titulos.partes);
  return { manchete, abertura: limpo ? f`${abertura} ${T.semAchado}` : abertura, secoes };
}

/** Motivo escrito de cada quebrada, pela linha. */
export const motivos = (r: Relatorio, T: TextosRelatorio) =>
  new Map(r.quebradas.linhas.map((x) => [x.linha, T.motivo(x.motivo)]));

/** Vizinhos com a mesma prova viram um trecho só: é um botão para o usuário. */
export function trechos(frase: Frase): { partes: Frase; prova?: Prova }[] {
  const saida: { partes: Frase; prova?: Prova }[] = [];
  for (const p of frase) {
    const fim = saida[saida.length - 1];
    if (fim && JSON.stringify(fim.prova) === JSON.stringify(p.prova)) fim.partes.push(p);
    else saida.push({ partes: [p], prova: p.prova });
  }
  return saida;
}

/** Provas do documento, na ordem de leitura. */
export const provas = (d: Documento): Prova[] =>
  [d.manchete, d.abertura, ...d.secoes.flatMap((s) => s.frases)].flat().flatMap((p) => p.prova ?? []);

function caminhoDe(r: Relatorio, indice: number, c?: Capitulo | null): string {
  if (indice === r.indice_formato) return r.campo_formato ?? "";
  const listas = (x: Relatorio | Capitulo): Campo[] =>
    [x.segredos, x.tipos_mistos, x.numeros_como_texto, x.datas_fora_iso, x.quase_sempre, x.nulos].flatMap((l) => l.itens as Campo[]);
  const campos = [...(c ? [...c.campos, ...listas(c)] : []), ...r.problemas, ...listas(r)];
  return campos.find((c) => c.indice === indice)?.caminho ?? "";
}

/** Cabeçalho da prova. `filtro`: o que a Tabela sabe filtrar e dá os mesmos registros; sem ele, a
 * prova só leva ao primeiro. */
export interface Sobre { titulo: Frase; filtro: { caminho: number; tem: boolean } | { caminho: number; comum: string } | null; caminho: string }

/** `c`: capítulo aberto. Nele a prova é só dos registros do formato, e a Tabela só dá a mesma conta
 * quando mais ninguém tem o campo. */
export function sobre(p: Prova, r: Relatorio, T: TextosRelatorio, c?: Capitulo | null): Sobre {
  const s = sobreArquivo(p, r, T, c);
  if (!c || !("indice" in p)) return s;
  if (p.tipo === "valor" && p.indice === r.indice_formato) return { ...s, titulo: T.capitulo.registrosDe(dado(c.valor)) };
  return c.campos.some((x) => x.indice === p.indice && x.exclusivo) ? s : { ...s, filtro: null };
}

function sobreArquivo(p: Prova, r: Relatorio, T: TextosRelatorio, cap?: Capitulo | null): Sobre {
  const P = T.prova;
  if (p.tipo === "quebradas") return { titulo: maiuscula(P.quebradas(r.unidade, r.quebradas.n)), filtro: null, caminho: "" };
  if (p.tipo === "parte") return { titulo: [dado(p.chave)], filtro: null, caminho: "" };
  if (p.tipo === "faixa")
    return { titulo: p.vazia !== undefined ? P.item(r.unidade, p.vazia + 1) : P.faixa(r.unidade, p.ini + 1, p.fim + 1), filtro: null, caminho: "" };
  const caminho = caminhoDe(r, p.indice, cap);
  const c = dado(nomeCampo(caminho));
  const base = { caminho, filtro: null };
  if (p.tipo === "valor") return { ...base, titulo: f`${c} ${dado(valorLido(p.valor))}`, filtro: { caminho: p.indice, comum: p.valor } };
  if (p.tipo === "tem") return { ...base, titulo: P.com(c, r.unidade), filtro: { caminho: p.indice, tem: true } };
  if (p.tipo === "tipos") return { ...base, titulo: P.outroTipo(c, p.principal) };
  // "Sem o campo" na Tabela é no registro inteiro: só é a mesma conta quando o campo é do topo.
  const topo = p.formato === null && r.quase_sempre.itens.some((x) => x.indice === p.indice && x.topo);
  return { ...base, titulo: P.sem(c, p.formato === null ? null : dado(p.formato)), filtro: topo ? { caminho: p.indice, tem: false } : null };
}
