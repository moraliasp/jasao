import assert from "node:assert/strict";
import { test } from "node:test";
import { ehJq, lerOrigem, lugar, maisPerto } from "../src/jq.ts";

test("filtro jq é reconhecido", () => {
  for (const s of [
    ".nivel", ' select(.nivel == "erro")', ".[0]", '."a b"', "map(.x)", ".. | numbers", "[.a, .b]", "{a: .b}", "{nivel, total}",
    'contem | .x', "x | length", "def f: .;", "reduce .[] as $x (0; . + $x)", "if .a then 1 else 2 end",
  ]) assert.equal(ehJq(s), true, s);
});

test("texto comum não vira filtro", () => {
  for (const s of ["", ".", "...", ".5", "erro", "keys", "length", "select", '{"a":1}', '{"a":', "{}", "a|b", "erro|test", "cobranca 501", "ana@x.com", "http://a.b/c", "if", "map de calor", "[1,2]"])
    assert.equal(ehJq(s), false, s);
});

test("origem em little-endian; vazia é null", () => {
  const b = new ArrayBuffer(12);
  const v = new DataView(b);
  [1417, 24, 300].forEach((n, i) => v.setUint32(4 * i, n, true));
  assert.deepEqual(lerOrigem(b), { total: 1417, linhas: Uint32Array.of(24, 300) });
  assert.equal(lerOrigem(new ArrayBuffer(0)), null);
});

test("resultado mais perto de uma linha", () => {
  const l = Uint32Array.of(10, 10, 20, 50);
  assert.deepEqual([0, 10, 14, 16, 36, 99].map((x) => maisPerto(l, x)), [0, 0, 1, 2, 3, 3]);
});

const de = (total: number, xs: number[]) => lugar({ total, linhas: Uint32Array.from(xs) });
const passo = (a: number, b: number, p: number) => Array.from({ length: Math.ceil((b - a) / p) }, (_, i) => a + i * p);

test("lugar dos resultados", () => {
  assert.equal(de(10, []), null);
  assert.deepEqual(de(1000, [2, 2, 8]), { tipo: "linhas", linhas: [3, 9] });
  assert.deepEqual(de(1000, passo(100, 200, 10)), { tipo: "trecho", de: 101, ate: 191 });
  assert.deepEqual(de(1000, passo(0, 1000, 10)), { tipo: "todo", menos: [] });
  assert.deepEqual(de(1000, [...passo(0, 400, 10), ...passo(600, 1000, 10)]), { tipo: "todo", menos: [[392, 600]] });
});
