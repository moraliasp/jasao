// Comparação de duas versões como relatório: transforma o `diff_estrutura` do núcleo em frases.
// Lógica pura (roda com `node --test`); a classe e os números vêm prontos do Rust.
import { linhasDoCampo, segmentos } from "./capitulo.ts";
import type { Dados, TextosComparar } from "./compararTextos.ts";
import type { DiffEstrutura, Mudanca } from "./diff.ts";
import { dado, enumerar, f, type Frase, maiuscula, nomeCampo } from "./relatorio.ts";

/** Quantas linhas uma frase cita antes de "outras N". */
const CITADAS = 8;

/** Uma mudança: a 1ª frase abre a prova; o efeito diz o que acontece com quem lê. `qual` é a
 * posição na lista do núcleo. */
export interface ItemMudanca { qual: number; frase: Frase; efeito: string }
/** "As linhas 52, 323 e outras 7 agora são JSON válido." com as linhas em base 0. */
export interface FraseLinhas { antes: string; linhas: number[]; mais: string; depois: string }
export interface SecaoComparar { titulo: string; classe: "quebra" | "compativel" | "consertado"; itens: ItemMudanca[]; linhas?: FraseLinhas }
export interface DocumentoComparar { manchete: Frase; abertura: string; nota: string; secoes: SecaoComparar[]; iguais: string }

/** Tipos que só um lado tem, com o nome da tela. Inteiro e decimal são "número", salvo quando a
 * mudança é justamente entre os dois; decimal aceita inteiro, como no núcleo. */
export function tiposQueMudaram([a, b]: [string[], string[]], T: TextosComparar): { saiu: string; entrou: string } {
  const numerico = (x: string) => x === "inteiro" || x === "decimal";
  const entreNumeros = a.some(numerico) && b.some(numerico);
  const so = (x: string[], y: string[]) => {
    const fora = x.filter((t) => !y.includes(t) && !(t === "inteiro" && y.includes("decimal")));
    const nomes = new Set(fora.map((t) => T.tipos[numerico(t) && !entreNumeros ? "numero" : t] ?? t));
    return enumerar([...nomes], T.e).map((p) => p.texto).join("");
  };
  return { saiu: so(a, b), entrou: so(b, a) };
}

/** Lado em que a mudança aparece (o mesmo de `nucleo::versoes`): a evidência da frase é a dele. */
const noAntes = (m: Mudanca) => ["campo_removido", "virou_obrigatorio", "tipo_estreitado", "variante_removida"].includes(m.regra);

function dados(m: Mudanca, T: TextosComparar): Dados {
  const [n, de] = noAntes(m) ? m.antes : m.depois;
  // A evidência da presença conta onde o campo está; a frase conta onde ele falta.
  const falta = m.regra === "virou_opcional" || m.regra === "virou_obrigatorio";
  const c = m.variante !== undefined ? dado(m.variante) : m.caminho === "." ? null : dado(nomeCampo(m.caminho));
  const topo = !m.caminho.includes("[]") && segmentos(m.caminho).length <= 1;
  return { c, n: falta ? de - n : n, de, topo, ...(m.tipos ? tiposQueMudaram(m.tipos, T) : { saiu: "", entrou: "" }) };
}

type Regra = TextosComparar["regras"][keyof TextosComparar["regras"]];
const regra = (m: Mudanca, T: TextosComparar): Regra => T.regras[m.regra as keyof TextosComparar["regras"]];

/** Título da prova da mudança. */
export const tituloMudanca = (m: Mudanca, T: TextosComparar): Frase => regra(m, T).titulo(dados(m, T));

export function montarComparacao(d: DiffEstrutura, T: TextosComparar): DocumentoComparar {
  const M = T.manchete;
  const itens = (classe: Mudanca["classe"]): ItemMudanca[] =>
    d.mudancas.flatMap((m, qual) => {
      if (m.classe !== classe) return [];
      const [x, r] = [dados(m, T), regra(m, T)];
      return [{ qual, frase: maiuscula(r.frase(x)), efeito: typeof r.efeito === "string" ? r.efeito : r.efeito(x) }];
    });
  const [quebra, compativel] = [itens("quebra"), itens("compativel")];
  const [boas, ruins] = d.linhas ?? [{ n: 0, linhas: [] }, { n: 0, linhas: [] }];
  const linhas = (l: { n: number; linhas: number[] }, [antes, depois]: [string, string]): FraseLinhas => {
    const quais = l.linhas.slice(0, CITADAS);
    return { antes, linhas: quais, mais: l.n > quais.length ? T.outras(l.n - quais.length) : "", depois };
  };

  const ruim: (string | Frase)[] = [];
  if (ruins.n) ruim.push(M.estraga(ruins.n));
  if (quebra.length) {
    const m = d.mudancas[quebra[0].qual];
    ruim.push(quebra.length > 1 ? M.quebras(quebra.length) : M.quebraQuem(m.caminho === "." ? null : dado(nomeCampo(m.caminho))));
  }
  const boa = boas.n ? M.conserta(boas.n, d.invalidas[1] === 0) : "";
  const manchete = ruim.length
    ? M.versao(boa ? M.mas(boa, enumerar(ruim, T.e)) : enumerar(ruim, T.e))
    : boa ? M.versao(M.eNada(boa))
    : f`${compativel.length ? M.nadaQuebra : M.igual}`;

  const secoes: SecaoComparar[] = [];
  if (ruins.n) secoes.push({ titulo: T.titulos.invalidas, classe: "quebra", itens: [], linhas: linhas(ruins, T.estragadas(ruins.n)) });
  if (quebra.length) secoes.push({ titulo: T.titulos.quebra, classe: "quebra", itens: quebra });
  if (compativel.length) secoes.push({ titulo: T.titulos.compativel, classe: "compativel", itens: compativel });
  if (boas.n) secoes.push({ titulo: T.titulos.consertado, classe: "consertado", itens: [], linhas: linhas(boas, T.consertadas(boas.n)) });
  const [ia, ib] = d.invalidas;
  return {
    manchete,
    abertura: `${T.tamanho(...d.registros, d.jsonl)} ${T.conta(quebra.length, compativel.length, d.iguais.length)}`,
    // Com tudo consertado (ou tudo estragado) a seção das linhas já diz isso.
    nota: (ia || ib) && !(d.linhas && boas.n === ia && ruins.n === ib) ? T.invalidas(ia, ib) : "",
    secoes,
    iguais: d.iguais.length ? T.iguais(d.iguais.length) : "",
  };
}

/** Todos os trechos do Zod que descrevem o caminho: o mesmo campo pode estar em vários formatos. */
function trechosDoCampo(codigo: string, caminho: string): string[] {
  const todas = codigo.split("\n");
  const saida: string[] = [];
  for (let de = 0; ; ) {
    const r = linhasDoCampo(codigo, "zod", caminho, de);
    if (!r) return saida;
    const bloco = todas.slice(r[0], r[1] + 1);
    const recuo = bloco[0].length - bloco[0].trimStart().length;
    saida.push(bloco.map((l) => l.slice(recuo)).join("\n").replace(/,$/, ""));
    de = r[1] + 1;
  }
}

/** O pedaço do schema que mudou, em cada versão; `""` no lado que não tem o campo. */
export function schemaMudou(d: DiffEstrutura, m: Mudanca): [string, string] {
  if (m.caminho === ".") return ["", ""];
  const [a, b] = d.schemas.map((c) => trechosDoCampo(c, m.caminho));
  const so = (x: string[], y: string[]) => [...new Set(x.filter((t) => !y.includes(t)))].join("\n");
  return [so(a, b), so(b, a)];
}
