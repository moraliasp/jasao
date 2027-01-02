import assert from "node:assert/strict";
import { test } from "node:test";
import { andar, areaDe, AREAS, ORDEM, vistaDa, type Modo } from "../src/areas.ts";
import { en, pt } from "../src/i18n.ts";

test("as sete vistas continuam, cada uma em uma área só", () => {
  const todas = ORDEM.flatMap((a) => [...AREAS[a]] as Modo[]);
  assert.deepEqual([...todas].sort(), ["arvore", "diff", "estrutura", "exportar", "resumo", "tabela", "texto"]);
  for (const a of ORDEM) for (const m of AREAS[a]) assert.equal(areaDe(m), a);
  for (const t of [pt, en]) {
    assert.deepEqual(Object.keys(t.painel.modos).sort(), [...todas].sort());
    assert.deepEqual(Object.keys(t.areas.nomes), ORDEM);
  }
});

test("a área volta à última vista; sem ela, a sugerida ou a primeira", () => {
  assert.equal(vistaDa("registros", {}, "arvore"), "arvore");
  assert.equal(vistaDa("registros", { registros: "texto" }, "tabela"), "texto");
  assert.equal(vistaDa("relatorio", { registros: "texto" }, "tabela"), "resumo");
  assert.equal(vistaDa("comparar", {}, "tabela"), "diff");
});

test("setas dão a volta; Home e End vão às pontas; outra tecla não anda", () => {
  const v = AREAS.registros;
  assert.equal(andar(v, "texto", "ArrowRight"), "tabela");
  assert.equal(andar(v, "tabela", "ArrowLeft"), "texto");
  assert.equal(andar(v, "arvore", "Home"), "tabela");
  assert.equal(andar(v, "arvore", "End"), "texto");
  assert.equal(andar(v, "arvore", "Enter"), null);
});
