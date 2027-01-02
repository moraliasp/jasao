// Frases do relatório, a partir dos achados que o núcleo grava em `dourados/relatorio`
// (`ATUALIZAR_DOURADOS=1 cargo test -p nucleo --test relatorio` regrava; com a mesma variável, este
// teste regrava os `.md`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { type Documento, emTexto, montar, motivos, provas, type Relatorio, sobre, trechos } from "../src/relatorio.ts";
import { relatorioEn, relatorioPt } from "../src/relatorioTextos.ts";

const PASTA = new URL("./dourados/relatorio/", import.meta.url);
const casos = readdirSync(PASTA).filter((x) => x.endsWith(".json")).map((x) => x.slice(0, -5));
const ler = (c: string): Relatorio => JSON.parse(readFileSync(new URL(`${c}.json`, PASTA), "utf8"));
const nome = (c: string) => `${c}.${["historia", "json-quebrado", "lista-quebrada"].includes(c) ? "json" : "jsonl"}`;
const md = (d: Documento) =>
  [`# ${emTexto(d.manchete)}`, emTexto(d.abertura), ...d.secoes.flatMap((s) => [`## ${s.titulo}`, ...s.frases.map(emTexto)])].join("\n\n") + "\n";

test("frases de cada exemplo, em português e inglês", () => {
  for (const c of casos) for (const [lang, T] of [["pt", relatorioPt], ["en", relatorioEn]] as const) {
    const quer = new URL(`${c}.${lang}.md`, PASTA);
    const saida = md(montar(ler(c), nome(c), T));
    if (process.env.ATUALIZAR_DOURADOS) writeFileSync(quer, saida);
    assert.equal(saida, readFileSync(quer, "utf8"), `${c}.${lang}`);
  }
});

const todas = (d: Documento) => [d.manchete, d.abertura, ...d.secoes.flatMap((s) => s.frases)];

test("vitrine: as frases aprovadas no mockup, com a prova de cada uma", () => {
  const d = montar(ler("vitrine"), "vitrine.jsonl", relatorioPt);
  assert.equal(emTexto(d.manchete), "vitrine.jsonl mistura seis formatos e tem cinco linhas quebradas");
  assert.equal(emTexto(d.abertura), "São 1.417 linhas, lidas até o fim.");
  const q = d.secoes[0].frases;
  assert.equal(emTexto(q[0]), "Cinco linhas não são JSON válido, cada uma por um motivo.");
  assert.equal(emTexto(q[0].filter((p) => p.prova?.tipo === "quebradas")), "Cinco linhas não são JSON válido");
  assert.equal(emTexto(q[1]), "A linha 1.257 está vazia e foi pulada.");
  assert.deepEqual([...motivos(ler("vitrine"), relatorioPt)].map(([linha, m]) => [linha + 1, m]), [
    [52, "vírgula sobrando no fim"], [323, "aspas simples no lugar de aspas duplas"],
    [569, "vírgula decimal no lugar do ponto"], [815, "cortado antes do fim"],
    [1017, "comentário, que não existe em JSON"],
  ]);
});

test("nada sai sem texto, e toda frase termina em ponto", () => {
  for (const c of casos) for (const T of [relatorioPt, relatorioEn]) {
    const d = montar(ler(c), nome(c), T);
    for (const x of todas(d)) assert.ok(!/undefined|NaN|null|  | ,|\[object/.test(emTexto(x).replace("is null in", "x")), emTexto(x));
    for (const s of d.secoes) for (const x of s.frases) assert.match(emTexto(x), /[.]$/);
  }
});

test("todo código de quebra tem texto nos dois idiomas", () => {
  const rust = readFileSync(new URL("../../core/src/erros.rs", import.meta.url), "utf8");
  const codigos = [...rust.matchAll(/Self::\w+(?: \{ \.\. \})? => "([a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.ok(codigos.length >= 15, String(codigos));
  for (const T of [relatorioPt, relatorioEn]) for (const c of [...codigos, "virgula_decimal", "comentario"])
    assert.notEqual(T.motivo(c), T.motivo("?"), c);
});

test("texto do arquivo sai marcado como dado, e invisível aparece como código", () => {
  const r = ler("rajada");
  r.problemas[0].caminho = ".<b>x</b>\u202e";
  const x = montar(r, "a.jsonl", relatorioPt);
  const partes = todas(x).flat().filter((p) => p.texto.includes("<b>"));
  assert.ok(partes.length > 0 && partes.every((p) => p.dado));
  assert.ok(!todas(x).some((fr) => emTexto(fr).includes("\u202e")));
});

test("singular e gênero", () => {
  const r = ler("vitrine");
  r.quebradas = { n: 1, linhas: [r.quebradas.linhas[0]], motivos: [["virgula_sobrando", 1]] };
  r.problemas = [{ ...r.problemas[0], n: 1, juntos: [], sem: null, trecho: null }];
  const d = montar(r, "a.jsonl", relatorioPt);
  assert.match(emTexto(d.manchete), /tem uma linha quebrada$/);
  assert.equal(emTexto(d.secoes[0].frases[0]), "A linha 52 não é JSON válido: vírgula sobrando no fim.");
  assert.match(emTexto(d.secoes[1].frases[0]), /^Um registro tem nivel erro, na linha 25\.$/);
});

test("toda prova tem título nos dois idiomas, e o filtro só aparece quando dá os mesmos registros", () => {
  for (const c of casos) for (const T of [relatorioPt, relatorioEn]) {
    const r = ler(c);
    for (const p of provas(montar(r, nome(c), T))) {
      const s = sobre(p, r, T);
      assert.ok(emTexto(s.titulo).trim() && !/undefined|NaN/.test(emTexto(s.titulo)), `${c} ${JSON.stringify(p)}`);
      if (p.tipo === "valor") assert.deepEqual(s.filtro, { caminho: p.indice, comum: p.valor });
      else if (p.tipo === "tem") assert.deepEqual(s.filtro, { caminho: p.indice, tem: true });
      else if (p.tipo !== "falta" || p.formato !== null) assert.equal(s.filtro, null);
      if ("indice" in p) assert.ok(s.caminho, `${c} ${JSON.stringify(p)}`);
    }
  }
});

test("vitrine: cada formato abre os registros dele, e a linha vazia abre as vizinhas", () => {
  const r = ler("vitrine");
  const d = montar(r, "vitrine.jsonl", relatorioPt);
  const tabela = d.secoes.find((s) => s.tabela)!.tabela!;
  assert.deepEqual(tabela.linhas.map((x) => x.valor), r.formatos.map((x) => x.valor));
  for (const x of tabela.linhas) assert.deepEqual(x.prova, { tipo: "valor", indice: r.indice_formato, valor: JSON.stringify(x.valor) });
  assert.deepEqual(provas(d).find((p) => p.tipo === "faixa"), { tipo: "faixa", ini: 1255, fim: 1257, vazia: 1256 });
});

test("vizinhos com a mesma prova viram um trecho só", () => {
  const p = { tipo: "tem", indice: 1 } as const;
  const g = trechos([{ texto: "a", prova: p }, { texto: "b", dado: true, prova: { ...p } }, { texto: "c" }]);
  assert.deepEqual(g.map((x) => x.partes.length), [2, 1]);
});
