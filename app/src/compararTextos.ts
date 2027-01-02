// Frases da comparação de duas versões, em pt-BR e inglês. `comparar.ts` escolhe quais entram.
import { f, type Frase, type Parte } from "./relatorio.ts";
import { porExtenso, porExtensoEn } from "./relatorioTextos.ts";

type Regras = "campo_removido" | "campo_novo_opcional" | "campo_novo_obrigatorio" | "virou_obrigatorio" | "virou_opcional"
  | "tipo_estreitado" | "tipo_alargado" | "tipo_trocado" | "variante_removida" | "variante_nova";
/** `c`: o campo, ou `null` no registro inteiro. `n` de `de`: onde a mudança aparece. `topo`: o campo
 * é do próprio registro. `saiu`/`entrou`: tipos. */
export interface Dados { c: Parte | null; n: number; de: number; topo: boolean; saiu: string; entrou: string }
type Regra = { frase: (d: Dados) => Frase; efeito: string | ((d: Dados) => string); titulo: (d: Dados) => Frase };

const num = new Intl.NumberFormat("pt-BR");
const n = porExtenso;
const quem = (d: Dados): Frase => (d.c ? f`o campo ${d.c}` : f`o registro`);
const nome = (d: Dados): Frase => (d.c ? f`${d.c}` : f`Registro`);
/** "em 345 dos 1.417 registros". */
const lugares = (d: Dados) => {
  const [um, varios] = d.topo ? ["registro", "registros"] : ["objeto", "objetos"];
  if (d.n === d.de) return d.n === 1 ? `no único ${um}` : `em todos os ${num.format(d.n)} ${varios}`;
  return `em ${n(d.n)} dos ${n(d.de)} ${varios}`;
};
const valores = (x: number) => `${n(x)} ${x === 1 ? "valor" : "valores"}`;
const registros = (x: number) => `${n(x)} ${x === 1 ? "registro" : "registros"}`;

export const compararPt = {
  fmt: (x: number) => num.format(x),
  e: "e",
  tipos: {
    nulo: "nulo", booleano: "booleano", inteiro: "número inteiro", decimal: "número decimal", numero: "número",
    texto: "texto", objeto: "objeto", lista: "lista",
  } as Record<string, string>,
  titulos: { quebra: "Quebra", compativel: "Compatível", consertado: "Consertado", invalidas: "Linhas quebradas" },

  manchete: {
    igual: "As duas versões têm a mesma estrutura",
    nadaQuebra: "A versão nova não quebra nada",
    versao: (x: Frase): Frase => f`A versão nova ${x}`,
    conserta: (x: number, todas: boolean): string => {
      if (x === 1) return todas ? "conserta a linha quebrada" : "conserta uma linha";
      return todas ? `conserta as ${n(x, true)} linhas` : `conserta ${n(x, true)} linhas`;
    },
    eNada: (x: string): Frase => f`${x} e não quebra nada`,
    mas: (a: string, b: Frase): Frase => f`${a}, mas ${b}`,
    estraga: (x: number) => `deixa ${n(x, true)} ${x === 1 ? "linha inválida" : "linhas inválidas"}`,
    quebraQuem: (c: Parte | null): Frase => (c ? f`quebra quem lê ${c}` : f`muda o tipo do registro`),
    quebras: (x: number) => `tem ${n(x, true)} mudanças que quebram`,
  },
  tamanho: (a: number, d: number, linhas: boolean) => {
    const u = (x: number) => (linhas ? `${n(x, true)} ${x === 1 ? "linha" : "linhas"}` : registros(x));
    return a === d ? `As duas têm ${u(a)}.` : `A de antes tem ${u(a)}; a nova, ${u(d)}.`;
  },
  conta: (q: number, c: number, iguais: number) => {
    const resto = iguais ? " e o restante da estrutura está igual." : ".";
    const qs = q === 1 ? "Uma mudança quebra quem consome o arquivo" : `${q > 10 ? num.format(q) : n(q, true).replace(/^./, (x) => x.toUpperCase())} mudanças quebram quem consome o arquivo`;
    if (q && c) return `${qs}, ${c === 1 ? "uma é compatível" : `${n(c, true)} são compatíveis`}${resto}`;
    if (q) return qs + resto;
    if (c) return (c === 1 ? "A única mudança de estrutura é compatível" : "Todas as mudanças de estrutura são compatíveis") + resto;
    return "Nenhum campo surgiu, sumiu ou mudou de tipo.";
  },
  invalidas: (a: number, d: number) => `Linhas que não são JSON válido ficaram fora da comparação: ${n(a, true)} antes, ${n(d, true)} depois.`,
  consertadas: (x: number): [string, string] => (x === 1 ? ["A linha ", " agora é JSON válido."] : ["As linhas ", " agora são JSON válido."]),
  estragadas: (x: number): [string, string] => (x === 1 ? ["A linha ", " deixou de ser JSON válido."] : ["As linhas ", " deixaram de ser JSON válido."]),
  outras: (x: number) => `outras ${num.format(x)}`,
  iguais: (x: number) => (x === 1 ? "Um caminho igual nas duas versões" : `${num.format(x)} caminhos iguais nas duas versões`),

  regras: {
    campo_removido: {
      frase: (d) => f`${quem(d)} não existe mais. Antes aparecia ${lugares(d)}.`,
      efeito: "Código que lê esse campo vai falhar.",
      titulo: (d) => f`${nome(d)}: não existe mais`,
    },
    campo_novo_opcional: {
      frase: (d) => f`${quem(d)} surgiu ${lugares(d)}.`,
      efeito: "Quem não conhece o campo continua funcionando.",
      titulo: (d) => f`${nome(d)}: campo novo`,
    },
    campo_novo_obrigatorio: {
      frase: (d) => f`${quem(d)} surgiu ${lugares(d)}.`,
      efeito: "A versão de antes não tem esse campo: quem exigir o campo recusa os dados antigos.",
      titulo: (d) => f`${nome(d)}: campo novo`,
    },
    virou_obrigatorio: {
      frase: (d) => f`${quem(d)} agora aparece sempre. Antes faltava ${lugares(d)}.`,
      efeito: "Quem exigir o campo recusa os dados antigos.",
      titulo: (d) => f`${nome(d)}: onde faltava`,
    },
    virou_opcional: {
      frase: (d) => f`${quem(d)} agora falta ${lugares(d)}. Antes aparecia sempre.`,
      efeito: "Código que conta com o campo pode falhar.",
      titulo: (d) => f`${nome(d)}: onde falta`,
    },
    tipo_estreitado: {
      frase: (d) => f`${quem(d)} não vem mais como ${d.saiu}. Antes eram ${valores(d.n)} assim.`,
      efeito: "Um schema feito para a versão nova recusa os dados antigos.",
      titulo: (d) => f`${nome(d)}: sem ${d.saiu}`,
    },
    tipo_alargado: {
      frase: (d) => f`${quem(d)} agora também vem como ${d.entrou}, em ${valores(d.n)}.`,
      efeito: "Código que espera só os tipos de antes pode falhar.",
      titulo: (d) => f`${nome(d)}: também ${d.entrou}`,
    },
    tipo_trocado: {
      frase: (d) => f`${quem(d)} mudou de ${d.saiu} para ${d.entrou} em ${valores(d.n)}.`,
      efeito: (d) => `Código que espera ${d.saiu} vai falhar.`,
      titulo: (d) => f`${nome(d)}: de ${d.saiu} para ${d.entrou}`,
    },
    variante_removida: {
      frase: (d) => f`o formato ${d.c!} não existe mais. Antes eram ${registros(d.n)}.`,
      efeito: "Código que espera esse formato fica sem ele.",
      titulo: (d) => f`${d.c!}: não existe mais`,
    },
    variante_nova: {
      frase: (d) => f`surgiu o formato ${d.c!}, com ${registros(d.n)}.`,
      efeito: "Código que só conhece os formatos de antes pode recusar esses registros.",
      titulo: (d) => f`${d.c!}: formato novo`,
    },
  } as Record<Regras, Regra>,

  prova: {
    rotulo: "Prova da mudança",
    procurando: "Procurando nas duas versões…",
    falhou: "Não foi possível montar esta prova.",
    sub: (total: number, mostra: number, coluna: boolean) =>
      `${total === 1 ? "1 registro" : `${num.format(total)} registros`}${coluna ? (total === 1 ? ", marcado na coluna à esquerda" : ", marcados na coluna à esquerda") : ""}.` +
      (mostra < total ? ` Aqui estão os ${num.format(mostra)} primeiros.` : ""),
    semPar: "As versões têm tamanhos diferentes: cada registro aparece só no lado da mudança.",
    item: (x: number, linha: boolean) => `${linha ? "Linha" : "Registro"} ${num.format(x)}`,
    antes: "antes",
    agora: "agora",
    abrir: (item: string, lado: string) => `Abrir ${item.toLowerCase()} na versão de ${lado}`,
    schema: "No schema",
    semCampo: "não existe",
    copiar: "Copiar schema novo",
    copiado: "Schema copiado",
    naoCopiou: "Não foi possível copiar",
  },
};
export type TextosComparar = typeof compararPt;

const numEn = new Intl.NumberFormat("en");
const w = porExtensoEn;
const s = (x: number, um: string, varios = `${um}s`) => `${w(x)} ${x === 1 ? um : varios}`;
const campo = (d: Dados): Frase => (d.c ? f`the ${d.c} field` : f`the record`);
const nomeEn = (d: Dados): Frase => (d.c ? f`${d.c}` : f`Record`);
const places = (d: Dados) => {
  const u = d.topo ? "record" : "object";
  if (d.n === d.de) return d.n === 1 ? `in the only ${u}` : `in all ${numEn.format(d.n)} ${u}s`;
  return `in ${w(d.n)} of ${w(d.de)} ${u}s`;
};

export const compararEn: TextosComparar = {
  fmt: (x) => numEn.format(x),
  e: "and",
  tipos: {
    nulo: "null", booleano: "boolean", inteiro: "integer", decimal: "decimal", numero: "number",
    texto: "string", objeto: "object", lista: "array",
  },
  titulos: { quebra: "Breaking", compativel: "Compatible", consertado: "Fixed", invalidas: "Broken lines" },
  manchete: {
    igual: "Both versions have the same structure",
    nadaQuebra: "The new version breaks nothing",
    versao: (x) => f`The new version ${x}`,
    conserta: (x, todas) => (x === 1 ? (todas ? "fixes the broken line" : "fixes one line") : `fixes ${todas ? "the " : ""}${w(x)} lines`),
    eNada: (x) => f`${x} and breaks nothing`,
    mas: (a, b) => f`${a}, but ${b}`,
    estraga: (x) => `leaves ${s(x, "line")} invalid`,
    quebraQuem: (c) => (c ? f`breaks code that reads ${c}` : f`changes the record type`),
    quebras: (x) => `has ${w(x)} breaking changes`,
  },
  tamanho: (a, d, linhas) => {
    const u = (x: number) => s(x, linhas ? "line" : "record");
    return a === d ? `Both have ${u(a)}.` : `The old one has ${u(a)}; the new one, ${u(d)}.`;
  },
  conta: (q, c, iguais) => {
    const resto = iguais ? " and the rest of the structure is the same." : ".";
    const qs = `${s(q, "change breaks", "changes break").replace(/^./, (x) => x.toUpperCase())} whoever consumes the file`;
    if (q && c) return `${qs}, ${w(c)} ${c === 1 ? "is" : "are"} compatible${resto}`;
    if (q) return qs + resto;
    if (c) return (c === 1 ? "The only structure change is compatible" : "All structure changes are compatible") + resto;
    return "No field appeared, disappeared or changed type.";
  },
  invalidas: (a, d) => `Lines that are not valid JSON were left out of the comparison: ${w(a)} before, ${w(d)} after.`,
  consertadas: (x) => (x === 1 ? ["Line ", " is now valid JSON."] : ["Lines ", " are now valid JSON."]),
  estragadas: (x) => (x === 1 ? ["Line ", " is no longer valid JSON."] : ["Lines ", " are no longer valid JSON."]),
  outras: (x) => `${numEn.format(x)} more`,
  iguais: (x) => (x === 1 ? "One path is the same in both versions" : `${numEn.format(x)} paths are the same in both versions`),
  regras: {
    campo_removido: {
      frase: (d) => f`${campo(d)} is gone. It used to appear ${places(d)}.`,
      efeito: "Code that reads this field will fail.",
      titulo: (d) => f`${nomeEn(d)}: gone`,
    },
    campo_novo_opcional: {
      frase: (d) => f`${campo(d)} appeared ${places(d)}.`,
      efeito: "Code that does not know the field keeps working.",
      titulo: (d) => f`${nomeEn(d)}: new field`,
    },
    campo_novo_obrigatorio: {
      frase: (d) => f`${campo(d)} appeared ${places(d)}.`,
      efeito: "The old version does not have this field: requiring it rejects the old data.",
      titulo: (d) => f`${nomeEn(d)}: new field`,
    },
    virou_obrigatorio: {
      frase: (d) => f`${campo(d)} is now always present. It used to be missing ${places(d)}.`,
      efeito: "Requiring the field rejects the old data.",
      titulo: (d) => f`${nomeEn(d)}: where it was missing`,
    },
    virou_opcional: {
      frase: (d) => f`${campo(d)} is now missing ${places(d)}. It used to be always present.`,
      efeito: "Code that relies on the field may fail.",
      titulo: (d) => f`${nomeEn(d)}: where it is missing`,
    },
    tipo_estreitado: {
      frase: (d) => f`${campo(d)} no longer comes as ${d.saiu}. There were ${s(d.n, "value")} like that.`,
      efeito: "A schema made for the new version rejects the old data.",
      titulo: (d) => f`${nomeEn(d)}: no more ${d.saiu}`,
    },
    tipo_alargado: {
      frase: (d) => f`${campo(d)} now also comes as ${d.entrou}, in ${s(d.n, "value")}.`,
      efeito: "Code that expects only the old types may fail.",
      titulo: (d) => f`${nomeEn(d)}: also ${d.entrou}`,
    },
    tipo_trocado: {
      frase: (d) => f`${campo(d)} changed from ${d.saiu} to ${d.entrou} in ${s(d.n, "value")}.`,
      efeito: (d) => `Code that expects ${d.saiu} will fail.`,
      titulo: (d) => f`${nomeEn(d)}: from ${d.saiu} to ${d.entrou}`,
    },
    variante_removida: {
      frase: (d) => f`the ${d.c!} format is gone. There were ${s(d.n, "record")}.`,
      efeito: "Code that expects this format no longer gets it.",
      titulo: (d) => f`${d.c!}: gone`,
    },
    variante_nova: {
      frase: (d) => f`the ${d.c!} format appeared, with ${s(d.n, "record")}.`,
      efeito: "Code that knows only the old formats may reject these records.",
      titulo: (d) => f`${d.c!}: new format`,
    },
  },
  prova: {
    rotulo: "Evidence of the change",
    procurando: "Searching both versions…",
    falhou: "Could not build this evidence.",
    sub: (total, mostra, coluna) =>
      `${total === 1 ? "1 record" : `${numEn.format(total)} records`}${coluna ? ", marked in the column on the left" : ""}.` +
      (mostra < total ? ` These are the first ${numEn.format(mostra)}.` : ""),
    semPar: "The versions have different sizes: each record is shown only on the side of the change.",
    item: (x, linha) => `${linha ? "Line" : "Record"} ${numEn.format(x)}`,
    antes: "before",
    agora: "now",
    abrir: (item, lado) => `Open ${item.toLowerCase()} in the ${lado === "before" ? "old" : "new"} version`,
    schema: "In the schema",
    semCampo: "not there",
    copiar: "Copy new schema",
    copiado: "Schema copied",
    naoCopiou: "Could not copy",
  },
};
