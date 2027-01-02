// Capítulo de um formato, a partir do que o núcleo grava em `dourados/capitulo`
// (`ATUALIZAR_DOURADOS=1`, no teste `capitulo` do núcleo e aqui, regrava).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { type Capitulo, linhasDoCampo, montarCapitulo, provaDoFormato, SAIDAS, segmentos } from "../src/capitulo.ts";
import { type Documento, emTexto, provas, type Relatorio, sobre } from "../src/relatorio.ts";
import { relatorioEn, relatorioPt } from "../src/relatorioTextos.ts";

const PASTA = new URL("./dourados/capitulo/", import.meta.url);
const casos = readdirSync(PASTA).filter((x) => x.endsWith(".json")).map((x) => x.slice(0, -5));
const ler = (c: string): Capitulo => JSON.parse(readFileSync(new URL(`${c}.json`, PASTA), "utf8"));
const rel: Relatorio = JSON.parse(readFileSync(new URL("./dourados/relatorio/vitrine.json", import.meta.url), "utf8"));
const md = (d: Documento) =>
  [`# ${emTexto(d.manchete)}`, emTexto(d.abertura), ...d.secoes.flatMap((s) => [`## ${s.titulo}`, ...s.frases.map(emTexto)])].join("\n\n") + "\n";

test("frases de cada formato, em português e inglês", () => {
  assert.equal(casos.length, rel.formatos.length);
  for (const c of casos) for (const [lang, T] of [["pt", relatorioPt], ["en", relatorioEn]] as const) {
    const quer = new URL(`${c}.${lang}.md`, PASTA);
    const d = montarCapitulo(rel, ler(c), T);
    if (process.env.ATUALIZAR_DOURADOS) writeFileSync(quer, md(d));
    assert.equal(md(d), readFileSync(quer, "utf8"), `${c}.${lang}`);
    for (const s of d.secoes) for (const x of s.frases) assert.match(emTexto(x), /^[^a-z].*[.]$/);
    assert.ok(!/undefined|NaN|\[object|  /.test(md(d)), c);
  }
});

test("a primeira prova é a dos registros do formato, e toda prova tem título", () => {
  for (const c of casos) for (const T of [relatorioPt, relatorioEn]) {
    const cap = ler(c);
    const ps = provas(montarCapitulo(rel, cap, T));
    assert.deepEqual(ps[0], provaDoFormato(rel, c));
    for (const p of ps) {
      const s = sobre(p, rel, T, cap);
      assert.ok(emTexto(s.titulo).trim() && !/undefined/.test(emTexto(s.titulo)), JSON.stringify(p));
      // A Tabela filtra o arquivo todo: só serve se nenhum outro formato tem o campo.
      if (s.filtro && "indice" in p && p.indice !== rel.indice_formato)
        assert.ok(cap.campos.some((x) => x.indice === p.indice && x.exclusivo), JSON.stringify(p));
    }
  }
});

test("todo campo é achado nas três linguagens", () => {
  for (const c of casos) {
    const cap = ler(c);
    for (const x of cap.campos) for (const [s] of SAIDAS) {
      const ls = linhasDoCampo(cap.codigo[s], s, x.caminho);
      assert.ok(ls, `${c} ${s} ${x.caminho}`);
      assert.match(cap.codigo[s].split("\n")[ls[0]], new RegExp(`^\\s*"?${segmentos(x.caminho).pop()}"?\\??:`));
    }
  }
});

test("campo com nome de palavra do schema não confunde a busca da linha", () => {
  const schema = JSON.stringify({ type: "object", properties: { properties: { type: "object", properties: { items: { type: "string" } }, required: ["items"] }, lista: { type: "array", items: { type: "object", properties: { x: { type: "null" } } } } } }, null, 2);
  const linha = (c: string) => { const l = linhasDoCampo(schema, "schema", c); return l && schema.split("\n").slice(l[0], l[1] + 1).join("").replace(/\s/g, ""); };
  assert.equal(linha(".properties.items"), '"items":{"type":"string"}');
  assert.equal(linha(".lista[].x"), '"x":{"type":"null"}');
  assert.equal(linha(".type"), null);
  assert.deepEqual(segmentos('.a["b.c"][].d'), ["a", "b.c", "d"]);
});

test("campo que falta ou vem nulo sai em seção própria, e a manchete não promete os mesmos campos", () => {
  const cap = ler("leitura");
  cap.campos = cap.campos.map((x) => (x.caminho === ".sensor" ? { ...x, regular: false } : x));
  cap.codigo.schema = cap.codigo.schema.replace(`"sensor", "medidas"`, `"medidas"`);
  const d = montarCapitulo(rel, cap, relatorioPt);
  assert.equal(emTexto(d.manchete), "leitura: 385 registros");
  assert.equal(emTexto(d.secoes.find((s) => s.titulo === "Nem sempre preenchidos")!.frases[0]), "O campo sensor falta ou vem nulo em parte dos registros.");
});

test("conferência: singular, plural e recusados", () => {
  const C = relatorioPt.capitulo;
  assert.equal(C.conferido(385, 0, 0), "Conferido contra os 385 registros: nenhum foge.");
  assert.equal(C.conferido(1, 1, 0), "Conferido contra o registro: 1 foge.");
  assert.equal(C.conferido(10, 0, 2), "Conferido contra os 10 registros: nenhum foge. 2 têm números grandes demais para conferir.");
});
