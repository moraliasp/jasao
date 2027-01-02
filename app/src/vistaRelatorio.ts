// Tela de abertura: o relatório no centro e, à direita, a prova da frase escolhida. Aqui só se
// desenha; as frases vêm de `relatorio.ts` e a prova, do núcleo. Uma aba em preparo mostra a
// leitura; ao seguir um arquivo, o relatório antigo fica até o novo chegar. Um formato da lista abre
// o capítulo dele no lugar do texto, com o schema em cima da prova.
import { type Capitulo, linhasDoCampo, montarCapitulo, provaDoFormato, type Saida, SAIDAS } from "./capitulo.ts";
import { copiarTexto } from "./copiar";
import { chamar, docAtivo } from "./doc";
import type { Alvo } from "./tabela.ts";
import { type Documento, type Frase, montar, motivos, type Parte, type Prova, provas, type Relatorio, sobre, trechos } from "./relatorio.ts";
import { relatorioEn, relatorioPt } from "./relatorioTextos.ts";
import { t } from "./i18n";
import { escAtributo, semInvisiveis, visivel } from "./texto.ts";

interface Item { registro: number; linha: number; byte: number; chave: string | null; antes: string; marca: string; depois: string; cor: number }
interface Resposta { total: number; itens: Item[]; posicoes: number[]; onde: [number, number] | null }

/** O que acender na coluna de solo. */
export type Destaque =
  | { registros: number[] }
  | { cor: number }
  | { faixa: [number, number] }
  | { parte: string };

export interface Opcoes {
  /** Nome do arquivo da aba ativa. */
  nome(): string;
  /** O aberto é o resultado de um filtro jq, não o arquivo: as contagens são só dele. */
  filtrado(): boolean;
  /** Cores da coluna, na ordem: o valor do formato de cada camada. */
  cores(): string[];
  /** Faixas em que a coluna se divide. */
  faixas(): number;
  destacar(d: Destaque | null): void;
  /** Abre o lugar do arquivo nos Registros. */
  abrir(linha: number, byte: number): void;
  filtrar(alvo: Alvo, campo: { caminho: string; tem: boolean | null; valor: string | null }): void;
}

/** Um texto com prova: o relatório ou um capítulo dele. */
interface Pagina { documento: Documento | null; ativa: Prova | null; rolagem: number }
interface PaginaCapitulo extends Pagina { valor: string; dados: Capitulo | null }
/** O que a tela guarda de cada aba de arquivo. */
interface Estado extends Pagina {
  doc: number | null; geracao: number; relatorio: Relatorio | null; capitulo: PaginaCapitulo | null;
}

const chaveDe = (p: Prova) => JSON.stringify(p);
/** `.a[].b` → `a`; `["a b"].c` → `a b`. */
const chaveDoTopo = (caminho: string) => {
  const aspas = /^\.?\[("(?:[^"\\]|\\.)*")\]/.exec(caminho);
  return aspas ? (JSON.parse(aspas[1]) as string) : /^\.?([^.[]*)/.exec(caminho)![1];
};

export function criarRelatorio(el: HTMLElement, o: Opcoes) {
  const T = t.lang.startsWith("pt") ? relatorioPt : relatorioEn;
  const P = T.prova;
  el.innerHTML = `<article class="rel-texto" tabindex="0"></article><div class="rel-lado"><section class="rel-schema" hidden></section><section class="rel-prova" id="rel-prova" aria-live="polite" hidden></section></div>`;
  const textoEl = el.querySelector<HTMLElement>(".rel-texto")!;
  const schemaEl = el.querySelector<HTMLElement>(".rel-schema")!;
  const provaEl = el.querySelector<HTMLElement>(".rel-prova")!;
  textoEl.setAttribute("aria-label", t.areas.nomes.relatorio);
  const nome = () => (o.filtrado() ? T.resultado : o.nome());
  provaEl.setAttribute("aria-label", P.rotulo);

  const estados = new WeakMap<object, Estado>();
  let atual: Estado | null = null;
  let visivelAgora = false;
  let pedido = 0; // relatório
  let pedidoProva = 0;
  let pedidoCapitulo = 0;
  let esperaCapitulo = 0;
  let espera = 0;
  let resposta: Resposta | null = null;
  let saida: Saida = "zod"; // vale para todos os capítulos
  let volta = 0; // o botão "Copiado" volta ao normal
  let lista: Prova[] = []; // provas do texto desenhado: `data-p` é a posição aqui

  const pagina = (e: Estado): Pagina => e.capitulo ?? e;
  const cabe = (e: Estado) => e === atual && visivelAgora;
  /** Cor da camada do formato `valor`; 5 é "outros". */
  const corDe = (valor: string) => {
    const i = o.cores().indexOf(valor);
    return i >= 0 && i < 4 ? i + 1 : 5;
  };

  // ---- Texto. ----

  const parte = (p: Parte) => (p.dado ? `<span class="dado">${visivel(p.texto)}</span>` : escAtributo(p.texto));
  /** `<span>` e não `<button>`: o trecho quebra de linha com a frase. */
  const abre = (p: Prova, dentro: string) => {
    lista.push(p);
    return `<span class="trecho" role="button" tabindex="0" data-p="${lista.length - 1}" aria-pressed="false" aria-controls="rel-prova">${dentro}</span>`;
  };
  const frase = (x: Frase) =>
    trechos(x).map((g) => { const h = g.partes.map(parte).join(""); return g.prova ? abre(g.prova, h) : h; }).join("");

  const voltar = () => `<button class="voltar" type="button" data-voltar><svg class="i" aria-hidden="true"><use href="#right"/></svg>${T.capitulo.voltar}</button>`;

  function desenhar(): void {
    const d = atual && pagina(atual).documento;
    if (!d) return;
    lista = [];
    textoEl.removeAttribute("aria-busy");
    const secoes = d.secoes.map((s) => {
      const corpo = s.tabela
        ? `<p class="nota">${frase(s.tabela.nota)}</p><ul class="formatos">${s.tabela.linhas.map((l) => {
            const dentro = `<span class="pt c${corDe(l.valor)}"></span><span class="nome">${visivel(l.nome.texto)}</span><span class="n">${l.n}</span><span class="pct">${l.pct}</span><svg class="i" aria-hidden="true"><use href="#right"/></svg>`;
            return `<li>${l.prova ? `<button class="linha" type="button" data-formato="${escAtributo(l.valor)}">${dentro}</button>` : `<span class="linha">${dentro}</span>`}</li>`;
          }).join("")}${s.tabela.mais ? `<li class="mais">${escAtributo(s.tabela.mais)}</li>` : ""}</ul>`
        : s.frases.map((x) => `<p>${frase(x)}</p>`).join("");
      return `<h2>${escAtributo(s.titulo)}</h2>${corpo}`;
    });
    textoEl.innerHTML = `${atual!.capitulo ? voltar() : ""}<h1>${frase(d.manchete)}</h1><p>${frase(d.abertura)}</p>${secoes.join("")}`;
    marcar();
  }

  /** Lendo, ou falhou: a tela diz qual dos dois. */
  function desenharEspera(falhou: boolean): void {
    lista = [];
    const c = atual?.capitulo;
    textoEl.setAttribute("aria-busy", String(!falhou));
    textoEl.innerHTML = `${c ? voltar() : ""}<h1><span class="dado">${visivel(c ? c.valor : nome())}</span></h1><p>${falhou ? (c ? T.capitulo.falhou : T.falhou) : c ? T.capitulo.lendo : T.lendo}</p>` +
      (falhou ? `<p class="nota">${T.falhouDica}</p><button class="btn" type="button" data-denovo>${T.denovo}</button>` : `<p class="nota" data-andamento></p>`);
    provaEl.hidden = schemaEl.hidden = true;
    o.destacar(null);
  }

  function marcar(): void {
    const p = atual && pagina(atual).ativa;
    const k = p ? chaveDe(p) : "";
    // Arquivo sem achado abre na prova do primeiro formato: a linha dele diz de onde ela veio.
    const fs = atual?.capitulo ? [] : textoEl.querySelectorAll<HTMLElement>("[data-formato]");
    for (const b of fs) b.toggleAttribute("aria-current", k === chaveDe(provaDoFormato(atual!.relatorio!, b.dataset.formato!)));
    for (const b of textoEl.querySelectorAll<HTMLElement>("[data-p]"))
      b.setAttribute("aria-pressed", String(chaveDe(lista[Number(b.dataset.p)]) === k));
  }

  // ---- Schema do capítulo. ----

  function desenharSchema(): void {
    const c = atual?.capitulo?.dados;
    schemaEl.hidden = !c;
    if (!c) return;
    const C = T.capitulo;
    const v = c.conferencia;
    const ruim = v.falham > 0;
    const abas = SAIDAS.map(([k, n]) => `<button role="tab" type="button" data-saida="${k}" aria-selected="${k === saida}" tabindex="${k === saida ? 0 : -1}" aria-controls="rel-codigo">${n}</button>`).join("");
    schemaEl.setAttribute("aria-label", C.codigo);
    schemaEl.innerHTML = `<header><h2>${C.schemaDe({ texto: c.valor, dado: true }).map(parte).join("")}</h2><div class="seg" role="tablist" aria-label="${escAtributo(C.linguagem)}">${abas}</div></header>` +
      `<p class="conf${ruim ? " ruim" : ""}"><svg class="i" aria-hidden="true"><use href="#${ruim ? "alert" : "check"}"/></svg><span>${escAtributo(C.conferido(c.registros, v.falham, v.recusados))}</span></p>` +
      `<pre id="rel-codigo" role="tabpanel" tabindex="0" aria-label="${escAtributo(C.codigo)}"></pre>` +
      `<footer><button class="btn forte" type="button" data-copiar><svg class="i" aria-hidden="true"><use href="#copy"/></svg><span aria-live="polite">${C.copiar}</span></button></footer>`;
    desenharCodigo();
  }

  /** O código, com as linhas do campo da prova acesas. */
  function desenharCodigo(): void {
    const c = atual?.capitulo?.dados;
    const pre = schemaEl.querySelector<HTMLElement>("pre");
    if (!c || !pre) return;
    const p = atual!.capitulo!.ativa;
    const caminho = p && "indice" in p ? sobre(p, atual!.relatorio!, T, c).caminho : "";
    const acesas = caminho ? linhasDoCampo(c.codigo[saida], saida, caminho) : null;
    pre.innerHTML = `<code>${c.codigo[saida].trimEnd().split("\n").map((l, i) =>
      `<span${acesas && i >= acesas[0] && i <= acesas[1] ? ' class="on"' : ""}>${visivel(l) || " "}</span>`).join("")}</code>`;
    const on = pre.querySelector<HTMLElement>(".on");
    if (on) pre.scrollTop = on.offsetTop - pre.clientHeight / 3;
  }

  /** Abre o capítulo do formato; `null` volta ao relatório. */
  function abrirFormato(valor: string | null): void {
    const e = atual;
    if (!e?.relatorio) return;
    const antes = e.capitulo?.valor;
    if (valor === null) {
      e.capitulo = null;
      pedidoCapitulo++;
      clearTimeout(esperaCapitulo);
      pintar(e);
      [...textoEl.querySelectorAll<HTMLElement>("[data-formato]")].find((b) => b.dataset.formato === antes)?.focus();
      return;
    }
    e.rolagem = textoEl.scrollTop;
    e.capitulo = { valor, dados: null, documento: null, ativa: null, rolagem: 0 };
    void carregarCapitulo(e, true);
  }

  async function carregarCapitulo(e: Estado, focar = false): Promise<void> {
    const c = e.capitulo!;
    const n = ++pedidoCapitulo;
    clearTimeout(esperaCapitulo);
    // Resposta rápida troca direto; só a demorada mostra a espera.
    const esperar = () => {
      desenharEspera(false);
      textoEl.scrollTop = 0;
      if (focar) textoEl.focus({ preventScroll: true });
    };
    if (!c.documento) esperaCapitulo = window.setTimeout(esperar, 150);
    let d: Capitulo | null = null;
    try {
      d = await chamar<Capitulo | null>("capitulo", { formato: c.valor });
    } catch {} // a tela diz que falhou
    if (n !== pedidoCapitulo || !cabe(e) || e.capitulo !== c) return;
    clearTimeout(esperaCapitulo);
    if (!d) {
      pedidoProva++;
      clearTimeout(espera);
      return desenharEspera(true);
    }
    c.dados = d;
    c.documento = montarCapitulo(e.relatorio!, d, T);
    pintar(e);
    if (focar) textoEl.focus({ preventScroll: true });
  }

  // ---- Prova. ----

  async function escolher(p: Prova | null): Promise<void> {
    const e = atual;
    if (!e) return;
    pagina(e).ativa = p;
    marcar();
    desenharCodigo();
    const n = ++pedidoProva;
    clearTimeout(espera);
    resposta = null;
    if (!p || !e.relatorio) {
      provaEl.hidden = true;
      return o.destacar(null);
    }
    // Resposta rápida troca direto; só a demorada mostra o "procurando".
    if (provaEl.hidden) desenharProva(p, e.relatorio, "espera");
    else espera = window.setTimeout(() => desenharProva(p, e.relatorio!, "espera"), 150);
    try {
      const r = await chamar<Resposta | null>("prova", { pergunta: p, formato: p.tipo === "faixa" ? null : (e.capitulo?.valor ?? null), k: o.faixas() });
      if (n !== pedidoProva || !cabe(e)) return;
      clearTimeout(espera);
      resposta = r;
      desenharProva(p, e.relatorio, r ? "pronta" : "falhou");
      acender(p, r);
    } catch {
      if (n !== pedidoProva || !cabe(e)) return;
      clearTimeout(espera);
      desenharProva(p, e.relatorio, "falhou");
      o.destacar(null);
    }
  }

  /** As quebradas já são cortes na coluna: não precisam de mais marca. */
  function acender(p: Prova, r: Resposta | null): void {
    if (!r || p.tipo === "quebradas") return o.destacar(null);
    if (p.tipo === "parte") return o.destacar({ parte: p.chave });
    if (p.tipo === "faixa") return o.destacar(p.vazia === undefined ? { faixa: [p.ini, p.fim] } : { registros: [p.vazia] });
    // Num JSON único não há registro para marcar: acende a parte onde o campo está.
    const rel = atual!.relatorio!;
    const cap = atual!.capitulo;
    // No capítulo, prova que vale para o formato inteiro acende a camada dele.
    if (cap && r.total === cap.dados?.registros && corDe(cap.valor) < 5) return o.destacar({ cor: corDe(cap.valor) });
    if (rel.unidade === "documento") return o.destacar({ parte: chaveDoTopo(sobre(p, rel, T).caminho) });
    // Um formato com camada própria acende a camada; o resto vira traço, registro a registro.
    if (!cap && p.tipo === "valor" && p.indice === rel.indice_formato) {
      const cor = corDe(JSON.parse(p.valor) as string);
      if (cor < 5) return o.destacar({ cor });
    }
    o.destacar({ registros: r.posicoes });
  }

  function desenharProva(p: Prova, rel: Relatorio, estado: "espera" | "pronta" | "falhou"): void {
    const r = estado === "pronta" ? resposta : null;
    const cap = atual!.capitulo?.dados;
    const s = sobre(p, rel, T, cap);
    const sub = estado === "espera" ? P.procurando : estado === "falhou" ? P.falhou : legenda(p, r!);
    const quais = p.tipo === "quebradas" ? motivos(rel, T) : null;
    const itens = (r?.itens ?? []).map((i, k) => linha(i, k, p, rel, quais)).join("");
    const acao = r && (r.itens.length || r.onde) ? (s.filtro ? P.verTodos(r.total) : r.onde || rel.unidade === "documento" ? P.ver : P.abrir(escAtributo(onde(r.itens[0].registro, p, rel)))) : "";
    provaEl.hidden = false;
    provaEl.setAttribute("aria-busy", String(estado === "espera"));
    provaEl.innerHTML = `<header><h2>${s.titulo.map(parte).join("")}</h2><p>${escAtributo(sub)}</p></header>` +
      (itens ? `<ol class="${quais ? "quebradas" : p.tipo === "parte" ? "itens" : rel.unidade === "documento" ? "registros so" : "registros"}">${itens}</ol>` : "") +
      (acao ? `<footer><button class="btn${cap ? "" : " forte"}" type="button" data-ver>${acao}</button></footer>` : "");
  }

  function legenda(p: Prova, r: Resposta): string {
    const corte = r.itens.length < r.total ? ` ${P.primeiros(r.itens.length)}` : "";
    if (p.tipo === "quebradas") {
      const n = atual!.relatorio!.quebradas.n;
      return P.quebradasSub + (r.itens.length < n ? ` ${P.primeiros(r.itens.length)}` : "");
    }
    if (p.tipo === "faixa") return (p.vazia === undefined ? P.faixaSub : P.vaziaSub) + corte;
    if (p.tipo === "parte") return r.total ? P.itens(r.total) + corte : P.valorSo;
    if (atual!.relatorio!.unidade === "documento") return P.noDocumento;
    return P.registros(r.total) + corte;
  }

  /** "linha 52" ou "registro 52", para dizer aonde o botão leva. */
  const onde = (registro: number, p: Prova, rel: Relatorio) =>
    P.item(p.tipo === "quebradas" ? "linha" : rel.unidade, registro + 1).map((x) => x.texto).join("").toLowerCase();

  /** Um item da prova. Só o primeiro entra na ordem do Tab: as setas andam pelos outros. */
  function linha(i: Item, k: number, p: Prova, rel: Relatorio, quais: Map<number, string> | null): string {
    const posicao = T.fmt(i.registro + 1);
    const nome = P.item(quais ? "linha" : rel.unidade, i.registro + 1).map((x) => x.texto).join("");
    const cru = `${visivel(i.antes)}${quais || i.marca ? `<mark${i.marca ? "" : ' class="falta"'}>${visivel(i.marca)}</mark>` : ""}${visivel(i.depois)}`;
    const vazia = p.tipo === "faixa" && p.vazia === i.registro;
    const dentro = quais
      ? `<span class="cab"><b>${nome}</b> ${escAtributo(quais.get(i.registro) ?? "")}</span><code>${cru}</code>`
      : p.tipo === "parte"
        ? `<span class="chave">${i.chave === null ? posicao : visivel(i.chave)}</span><code>${cru}</code>`
        : `<span class="num">${rel.unidade === "documento" ? "" : posicao}</span><span class="pt c${i.cor}"></span>${vazia ? `<em>${P.vazia}</em>` : `<code>${cru}</code>`}`;
    const rotulo = p.tipo === "parte" ? semInvisiveis(i.chave ?? posicao) : onde(i.registro, p, rel);
    return `<li><button type="button" data-i="${k}" tabindex="${k ? -1 : 0}" title="${escAtributo(rel.unidade === "documento" && p.tipo !== "parte" ? P.ver : P.abrir(rotulo))}">${dentro}</button></li>`;
  }

  // ---- Eventos. ----

  textoEl.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    if (alvo.closest("[data-denovo]")) return void (atual?.capitulo ? carregarCapitulo(atual, true) : carregar(true));
    if (alvo.closest("[data-voltar]")) return abrirFormato(null);
    const fmt = alvo.closest<HTMLElement>("[data-formato]");
    if (fmt) return abrirFormato(fmt.dataset.formato!);
    const b = alvo.closest<HTMLElement>("[data-p]");
    // Arrastar para copiar a frase não é clique.
    if (b && getSelection()?.isCollapsed !== false) void escolher(lista[Number(b.dataset.p)]);
  });
  textoEl.addEventListener("keydown", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("span[data-p]");
    if (!b || (e.key !== "Enter" && e.key !== " ") || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    void escolher(lista[Number(b.dataset.p)]);
  });
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !atual?.capitulo || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    abrirFormato(null);
  });
  const trocarSaida = (b: HTMLElement) => {
    saida = b.dataset.saida as Saida;
    for (const x of schemaEl.querySelectorAll<HTMLElement>("[data-saida]")) {
      x.setAttribute("aria-selected", String(x === b));
      x.tabIndex = x === b ? 0 : -1;
    }
    desenharCodigo();
  };
  schemaEl.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    const aba = alvo.closest<HTMLElement>("[data-saida]");
    if (aba) return trocarSaida(aba);
    const b = alvo.closest<HTMLElement>("[data-copiar]");
    const c = atual?.capitulo?.dados;
    if (!b || !c) return;
    const dizer = (x: string) => (b.querySelector("span")!.textContent = x);
    clearTimeout(volta);
    copiarTexto(c.codigo[saida]).then(() => dizer(T.capitulo.copiado), () => dizer(T.capitulo.naoCopiou));
    volta = window.setTimeout(() => dizer(T.capitulo.copiar), 2000);
  });
  schemaEl.addEventListener("keydown", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-saida]");
    const passo = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
    if (!b || !passo) return;
    e.preventDefault();
    const todas = [...schemaEl.querySelectorAll<HTMLElement>("[data-saida]")];
    const alvo = todas[(todas.indexOf(b) + passo + todas.length) % todas.length];
    trocarSaida(alvo);
    alvo.focus();
  });
  provaEl.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    const b = alvo.closest<HTMLElement>("[data-i]");
    if (b) {
      const i = resposta!.itens[Number(b.dataset.i)];
      return o.abrir(i.linha, i.byte);
    }
    const p = atual && pagina(atual).ativa;
    if (!p || !resposta || !alvo.closest("[data-ver]")) return;
    const s = sobre(p, atual!.relatorio!, T, atual!.capitulo?.dados);
    if (s.filtro) {
      const f = s.filtro;
      return o.filtrar(f, { caminho: s.caminho, tem: "tem" in f ? f.tem : null, valor: "comum" in f ? f.comum : null });
    }
    const [l, b0] = resposta.onde ?? [resposta.itens[0].linha, resposta.itens[0].byte];
    o.abrir(l, b0);
  });
  provaEl.addEventListener("keydown", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (!b) return;
    const todos = [...provaEl.querySelectorAll<HTMLElement>("[data-i]")];
    const i = Number(b.dataset.i);
    const para = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: todos.length - 1 } as Record<string, number>)[e.key];
    if (para === undefined) return;
    e.preventDefault();
    const alvo = todos[para];
    if (!alvo) return;
    b.tabIndex = -1;
    alvo.tabIndex = 0;
    alvo.focus();
  });

  // ---- Leitura. ----

  /** Pede o relatório da aba. O antigo continua na tela até o novo chegar. */
  async function carregar(forcar = false): Promise<void> {
    const e = atual;
    if (!e || (e.relatorio && !forcar)) return;
    const n = ++pedido;
    if (!pagina(e).documento) desenharEspera(false);
    let r: Relatorio | null = null;
    try {
      r = await chamar<Relatorio | null>("relatorio");
    } catch {} // a tela diz que falhou
    if (n !== pedido || !cabe(e)) return;
    if (!r) return desenharEspera(true);
    e.relatorio = r;
    e.documento = montar(r, semInvisiveis(nome()), T);
    const c = e.capitulo;
    if (c && r.indice_formato !== null && r.formatos.some((x) => x.valor === c.valor)) return void carregarCapitulo(e);
    e.capitulo = null;
    pintar(e);
  }

  /** Texto e prova; a frase escolhida continua, se ainda existir. Sem escolha, a primeira. */
  function pintar(e: Estado): void {
    const pg = pagina(e);
    desenhar();
    desenharSchema();
    textoEl.scrollTop = pg.rolagem;
    const todas = provas(pg.documento!);
    const ativa = pg.ativa;
    const mesma = ativa && todas.find((p) => chaveDe(p) === chaveDe(ativa));
    const doTipo = ativa && todas.find((p) => p.tipo === ativa.tipo && "indice" in p === "indice" in ativa);
    void escolher(mesma || doTipo || todas[0] || null);
  }

  return {
    /** Mostra o relatório da `aba`. `pronto`: a inferência acabou e dá para montar. */
    mostrar(aba: object, geracao: number, pronto: boolean): void {
      visivelAgora = true;
      const doc = docAtivo();
      let e = estados.get(aba);
      if (!e) estados.set(aba, (e = { doc, geracao, relatorio: null, documento: null, ativa: null, rolagem: 0, capitulo: null }));
      // Releitura do mesmo arquivo (Seguir, resultado de jq): refaz, mantendo o texto na tela.
      if (e.doc !== doc || e.geracao !== geracao) Object.assign(e, { doc, geracao, relatorio: null });
      atual = e;
      pedido++;
      if (e.relatorio && e.capitulo && !e.capitulo.documento) return void carregarCapitulo(e);
      if (e.relatorio) return pintar(e);
      if (pagina(e).documento) {
        desenhar();
        desenharSchema();
      }
      else desenharEspera(false);
      if (pronto) void carregar();
    },
    /** Sai da tela: resposta em voo não pinta e a coluna volta ao normal. */
    esconder(): void {
      if (!visivelAgora) return;
      if (atual) pagina(atual).rolagem = textoEl.scrollTop;
      visivelAgora = false;
      pedidoProva++;
      pedidoCapitulo++;
      clearTimeout(esperaCapitulo);
      clearTimeout(espera);
      o.destacar(null);
    },
    /** A inferência da aba na tela acabou. */
    inferiu: () => void (visivelAgora && carregar()),
    /** A legenda da coluna chegou depois do texto: acerta os quadradinhos e a prova aberta. */
    coloriu(): void {
      const linhas = atual?.documento?.secoes.find((s) => s.tabela)?.tabela?.linhas;
      if (!visivelAgora || !linhas || !atual!.relatorio) return;
      textoEl.querySelectorAll(".formatos .pt").forEach((x, i) => (x.className = `pt c${corDe(linhas[i].valor)}`));
      const p = pagina(atual!).ativa;
      if (p) void escolher(p);
    },
    /** Até onde a leitura foi, enquanto não há relatório. */
    andamento(msg: string): void {
      const a = textoEl.querySelector<HTMLElement>("[data-andamento]");
      if (a) a.textContent = msg;
    },
    focar: () => textoEl.focus({ preventScroll: true }),
  };
}
