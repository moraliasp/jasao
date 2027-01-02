// Comparação como relatório: a manchete e as frases saem dos números do núcleo; a classe também.
import assert from "node:assert/strict";
import { test } from "node:test";
import { montarComparacao, schemaMudou, tiposQueMudaram, tituloMudanca } from "../src/comparar.ts";
import { compararEn, compararPt } from "../src/compararTextos.ts";
import type { DiffEstrutura, Mudanca } from "../src/diff.ts";
import { emTexto } from "../src/relatorio.ts";

const temperatura: Mudanca = { caminho: ".medidas.temperatura", regra: "tipo_trocado", classe: "quebra", antes: [385, 385], depois: [385, 385], tipos: [["texto"], ["inteiro", "decimal"]] };
const cupom: Mudanca = { caminho: ".cupom", regra: "campo_novo_opcional", classe: "compativel", antes: [0, 1412], depois: [345, 1417] };
const base: DiffEstrutura = {
  mudancas: [], iguais: [".", ".tipo"], invalidas: [0, 0], jsonl: true, registros: [1417, 1417],
  linhas: [{ n: 0, linhas: [] }, { n: 0, linhas: [] }], schemas: ["", ""],
};
const consertadas = { n: 5, linhas: [51, 322, 568, 814, 1016] };
const vitrine: DiffEstrutura = { ...base, mudancas: [temperatura, cupom], invalidas: [5, 0], linhas: [consertadas, base.linhas![1]] };
const pt = (d: DiffEstrutura) => montarComparacao(d, compararPt);
const manchete = (d: DiffEstrutura) => emTexto(pt(d).manchete);

test("o caso do desenho: conserta, quebra uma coisa e acrescenta outra", () => {
  const r = pt(vitrine);
  assert.equal(emTexto(r.manchete), "A versão nova conserta as cinco linhas, mas quebra quem lê medidas.temperatura");
  assert.equal(r.abertura, "As duas têm 1.417 linhas. Uma mudança quebra quem consome o arquivo, uma é compatível e o restante da estrutura está igual.");
  assert.deepEqual(r.secoes.map((s) => s.titulo), ["Quebra", "Compatível", "Consertado"]);
  assert.equal(emTexto(r.secoes[0].itens[0].frase), "O campo medidas.temperatura mudou de texto para número em 385 valores.");
  assert.equal(r.secoes[0].itens[0].efeito, "Código que espera texto vai falhar.");
  assert.equal(emTexto(r.secoes[1].itens[0].frase), "O campo cupom surgiu em 345 dos 1.417 registros.");
  assert.deepEqual(r.secoes[1].itens[0].qual, 1, "a prova usa a posição na lista do núcleo");
  assert.deepEqual(r.secoes[2].linhas, { antes: "As linhas ", linhas: consertadas.linhas, mais: "", depois: " agora são JSON válido." });
  assert.equal(r.nota, "", "a seção Consertado já diz");
});

test("manchete: cada combinação diz só o que aconteceu", () => {
  assert.equal(manchete(base), "As duas versões têm a mesma estrutura");
  assert.equal(manchete({ ...base, mudancas: [cupom] }), "A versão nova não quebra nada");
  assert.equal(manchete({ ...base, invalidas: [1, 0], linhas: [{ n: 1, linhas: [3] }, base.linhas![1]] }), "A versão nova conserta a linha quebrada e não quebra nada");
  assert.equal(manchete({ ...base, mudancas: [temperatura, temperatura], invalidas: [0, 2], linhas: [base.linhas![0], { n: 2, linhas: [3, 4] }] }),
    "A versão nova deixa duas linhas inválidas e tem duas mudanças que quebram");
  assert.equal(manchete({ ...base, mudancas: [{ ...temperatura, caminho: "." }] }), "A versão nova muda o tipo do registro");
});

test("linhas demais viram contagem; sem casar, só o total de inválidas", () => {
  const r = pt({ ...base, invalidas: [40, 1], linhas: [{ n: 40, linhas: Array.from({ length: 40 }, (_, i) => i) }, base.linhas![1]] });
  assert.equal(r.secoes[0].linhas!.linhas.length, 8);
  assert.equal(r.secoes[0].linhas!.mais, "outras 32");
  const s = pt({ ...base, registros: [10, 12], linhas: null, invalidas: [1, 0] });
  assert.equal(s.nota, "Linhas que não são JSON válido ficaram fora da comparação: uma antes, zero depois.");
  assert.match(s.abertura, /^A de antes tem dez linhas; a nova, 12 linhas\./);
});

test("presença: a frase conta onde o campo falta", () => {
  const m: Mudanca = { caminho: ".itens[].preco", regra: "virou_opcional", classe: "quebra", antes: [8, 8], depois: [5, 8] };
  assert.equal(emTexto(pt({ ...base, mudancas: [m] }).secoes[0].itens[0].frase), "O campo itens[].preco agora falta em três dos oito objetos. Antes aparecia sempre.");
});

test("tipos: número cobre inteiro e decimal, menos quando a troca é entre eles", () => {
  assert.deepEqual(tiposQueMudaram([["texto"], ["inteiro", "decimal"]], compararPt), { saiu: "texto", entrou: "número" });
  assert.deepEqual(tiposQueMudaram([["inteiro"], ["decimal"]], compararPt), { saiu: "", entrou: "número decimal" });
  assert.deepEqual(tiposQueMudaram([["inteiro"], ["nulo", "inteiro", "texto"]], compararEn), { saiu: "", entrou: "null and string" });
});

test("schema: só o trecho que mudou, em qualquer formato da união", () => {
  const zod = (t: string) => `import { z } from "zod";\n\nexport const Registro = z.discriminatedUnion("tipo", [\n  z.object({\n    tipo: z.literal("a"),\n    valor: z.int(),\n  }),\n  z.object({\n    tipo: z.literal("b"),\n    valor: ${t},\n  }),\n]);\n`;
  const d = { ...base, schemas: [zod("z.string()"), zod("z.number()")] as [string, string] };
  assert.deepEqual(schemaMudou(d, { ...temperatura, caminho: ".valor" }), ["valor: z.string()", "valor: z.number()"]);
  assert.deepEqual(schemaMudou(d, { ...cupom }), ["", ""]);
});

test("toda regra tem frase, efeito e título nos dois idiomas", () => {
  for (const T of [compararPt, compararEn])
    for (const k of Object.keys(T.regras)) {
      const m: Mudanca = { caminho: ".x", regra: k, classe: "quebra", antes: [1, 2], depois: [2, 3], ...(k.startsWith("tipo") ? { tipos: [["texto"], ["nulo"]] as [string[], string[]] } : {}), ...(k.startsWith("variante") ? { variante: "v" } : {}) };
      const i = montarComparacao({ ...base, mudancas: [m] }, T).secoes[0].itens[0];
      const tudo = `${emTexto(i.frase)}|${i.efeito}|${emTexto(tituloMudanca(m, T))}`;
      assert.ok(/^\p{Lu}/u.test(tudo) && !/undefined|null\b.*undefined|\[object/.test(tudo), tudo);
    }
});
