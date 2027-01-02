import assert from "node:assert/strict";
import { test } from "node:test";
import { agrupar, bordas, empilhar, estratos, graduacao, misturas, quantasFaixas, type Faixa } from "../src/camadas.ts";

const so = (c: number, n = 10): Faixa => [0, 1, 2, 3, 4, 5].map((i) => (i === c ? n : 0));

test("faixas: um registro por faixa no arquivo curto, mistura no longo", () => {
  assert.deepEqual([0, 4, 72, 73, 600, 1417, 5e7].map(quantasFaixas), [0, 4, 72, 6, 50, 72, 72]);
});

test("bordas somam a largura toda, mesmo em faixa só de quebradas", () => {
  const vazia = so(1, 0);
  for (const fs of [[so(1), so(2), so(0)], [vazia, vazia, vazia, so(3)], [so(1), vazia, vazia, vazia]]) {
    for (const b of bordas(fs)) assert.ok(Math.abs(b[5] - 1) < 1e-9);
  }
  assert.deepEqual(bordas([so(1), vazia, vazia, vazia])[3][0], 1); // repete a de cima
});

test("misturas: só as cores presentes, dentro da coluna", () => {
  const m = misturas([so(1), [0, 5, 5, 0, 0, 0], so(2)], 100, 300);
  assert.deepEqual(m.map((x) => x.cor), [1, 2]);
  for (const n of m.flatMap((x) => x.d.match(/[\d.]+/g)!.map(Number))) assert.ok(n <= 300);
  assert.deepEqual(m.every((x) => !x.d.includes("NaN")), true);
  assert.deepEqual(misturas([], 100, 300), []);
});

test("estratos juntam vizinhos iguais", () => {
  assert.deepEqual(estratos([so(1, 1), so(1, 1), so(2, 1), so(2, 0), so(0, 1)]), [[1, 0, 2], [2, 2, 4], [0, 4, 5]]);
});

test("graduação redonda, com as pontas e sem rótulo encostado", () => {
  assert.deepEqual(graduacao(1417, 790), [1, 250, 500, 750, 1000, 1250, 1417]);
  assert.deepEqual(graduacao(1, 790), [1]);
  assert.deepEqual(graduacao(3, 790), [1, 2, 3]);
  assert.deepEqual(graduacao(0, 790), []);
  for (const n of [2, 7, 12, 99, 1001, 123_456, 50_000_000]) {
    const g = graduacao(n, 400);
    assert.ok(g.length <= 8);
    assert.deepEqual(g.every(Number.isInteger), true);
    for (let i = 1; i < g.length; i++) assert.ok(((g[i] - g[i - 1]) / n) * 400 >= 15);
  }
});

test("quebradas vizinhas viram um grupo na linha da primeira", () => {
  const g = agrupar([[0, 2, 3], [1, 1, 8], [9, 1, 90]], 100, 200, 16);
  assert.deepEqual(g.map((x) => [x.quantas, x.primeiro]), [[3, 3], [1, 90]]);
});

test("partes do JSON único ocupam a altura, menos o que não foi lido", () => {
  const p = (nome: string | null, bytes: number) => ({ nome, n: 1, linha: 0, byte: 0, bytes });
  const e = empilhar({ partes: [p(null, 10), p("a", 40), p("b", 30)], resto: 20 }, 200);
  assert.deepEqual(e.map((x) => [x.cor, x.y, x.h, x.pct]), [[0, 0, 20, 10], [1, 20, 80, 40], [2, 100, 60, 30]]);
});
