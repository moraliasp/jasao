// Comparação de estrutura como relatório: o texto à esquerda e, à direita, a prova da mudança
// escolhida com o mesmo registro nas duas versões e o pedaço do schema que mudou. As frases vêm de
// `comparar.ts`; a prova, do comando `prova_mudanca`.
import { montarComparacao, schemaMudou, tituloMudanca } from "./comparar.ts";
import { compararEn, compararPt } from "./compararTextos.ts";
import { copiarTexto } from "./copiar";
import type { DiffEstrutura, Mudanca } from "./diff.ts";
import { chamar, docAtivo } from "./doc";
import { t } from "./i18n";
import type { Frase } from "./relatorio.ts";
import { escAtributo, visivel } from "./texto.ts";

interface Item { registro: number; linha: number; byte: number; antes: string; marca: string; depois: string }
interface Par { registro: number; antes: Item | null; depois: Item | null }
interface Resposta { total: number; itens: Par[]; posicoes: number[]; lado: "antes" | "depois"; pareada: boolean }

export interface Opcoes {
  /** Faixas em que a coluna de solo se divide. */
  faixas(): number;
  /** Acende os registros na coluna do arquivo ativo; `null` apaga. */
  destacar(registros: number[] | null): void;
  /** Abre o lugar num dos dois arquivos. */
  abrir(doc: number, linha: number, byte: number): void;
}

export function criarComparar(el: HTMLElement, o: Opcoes) {
  const T = t.lang.startsWith("pt") ? compararPt : compararEn;
  const P = T.prova;
  let d: DiffEstrutura | null = null;
  let par: [number, number] = [0, 0];
  let ativa = -1;
  let pedido = 0;
  let espera = 0;
  let volta = 0;

  const textoDe = () => el.querySelector<HTMLElement>(".rel-texto");
  const provaDe = () => el.querySelector<HTMLElement>(".rel-prova")!;
  const frase = (x: Frase) => x.map((p) => (p.dado ? `<span class="dado">${visivel(p.texto)}</span>` : escAtributo(p.texto))).join("");

  function mostrar(r: DiffEstrutura, docs: [number, number]): void {
    const mesmo = d && JSON.stringify(d) === JSON.stringify(r) && par[0] === docs[0] && par[1] === docs[1];
    if (mesmo && textoDe()) return void escolher(ativa); // voltou à vista: nada mudou, só reacende
    d = r;
    par = docs;
    const c = montarComparacao(r, T);
    const secoes = c.secoes.map((s) => {
      const itens = s.itens.map((m) =>
        `<p><span class="trecho" role="button" tabindex="0" data-q="${m.qual}" aria-pressed="false" aria-controls="cmp-prova">${frase(m.frase)}</span> ${escAtributo(m.efeito)}</p>`).join("");
      const l = s.linhas;
      const lado = s.classe === "consertado" ? P.agora : P.antes;
      const links = l?.linhas.map((n) => `<button class="lk num" type="button" data-linha="${n}" title="${escAtributo(P.abrir(P.item(n + 1, true), lado))}">${T.fmt(n + 1)}</button>`) ?? [];
      if (l?.mais) links.push(l.mais);
      const lista = links.length > 1 ? `${links.slice(0, -1).join(", ")} ${T.e} ${links[links.length - 1]}` : links.join("");
      return `<h2 class="${s.classe}">${escAtributo(s.titulo)}</h2>${itens}${l ? `<p>${l.antes}${lista}${l.depois}</p>` : ""}`;
    }).join("");
    el.innerHTML = `<div class="rel cmp"><article class="rel-texto" tabindex="0" aria-label="${escAtributo(t.diff.rotulo)}"><h1>${frase(c.manchete)}</h1><p>${escAtributo(c.abertura)}</p>${secoes}` +
      (c.nota ? `<p class="nota">${escAtributo(c.nota)}</p>` : "") +
      (c.iguais ? `<details class="nota"><summary>${escAtributo(c.iguais)}</summary><ul>${r.iguais.map((x) => `<li>${visivel(x)}</li>`).join("")}</ul></details>` : "") +
      `</article><div class="rel-lado"><section class="rel-prova" id="cmp-prova" aria-live="polite" aria-label="${escAtributo(P.rotulo)}" hidden></section></div></div>`;
    void escolher(c.secoes.flatMap((s) => s.itens)[0]?.qual ?? -1);
  }

  async function escolher(qual: number): Promise<void> {
    ativa = qual;
    const n = ++pedido;
    clearTimeout(espera);
    for (const b of el.querySelectorAll<HTMLElement>("[data-q]")) b.setAttribute("aria-pressed", String(Number(b.dataset.q) === qual));
    const m = d?.mudancas[qual];
    if (!m) {
      provaDe().hidden = true;
      return o.destacar(null);
    }
    // Resposta rápida troca direto; só a demorada mostra o "procurando".
    if (provaDe().hidden) desenhar(m, null, P.procurando);
    else espera = window.setTimeout(() => desenhar(m, null, P.procurando), 150);
    let r: Resposta | null = null;
    try {
      r = await chamar<Resposta | null>("prova_mudanca", { antes: par[0], depois: par[1], qual, k: o.faixas() });
    } catch {} // a tela diz que falhou
    if (n !== pedido) return;
    clearTimeout(espera);
    const acesa = r && (r.pareada ? par.includes(docAtivo()!) : docAtivo() === par[r.lado === "antes" ? 0 : 1]);
    o.destacar(acesa ? r!.posicoes : null);
    desenhar(m, r, r ? P.sub(r.total, r.itens.length, !!acesa) + (r.pareada ? "" : ` ${P.semPar}`) : P.falhou);
  }

  function desenhar(m: Mudanca, r: Resposta | null, sub: string): void {
    let k = 0;
    const lado = (p: Par, qual: 0 | 1) => {
      const i = qual ? p.depois : p.antes;
      if (!i) return "";
      const nome = qual ? P.agora : P.antes;
      const cru = `${visivel(i.antes)}${i.marca ? `<mark>${visivel(i.marca)}</mark>` : ""}${visivel(i.depois)}`;
      const dica = escAtributo(P.abrir(P.item(p.registro + 1, d!.jsonl), nome));
      return `<button type="button" class="${qual ? "agora" : "antes"}" data-lado="${qual}" data-l="${i.linha}" data-b="${i.byte}" tabindex="${k++ ? -1 : 0}" title="${dica}"><span>${nome}</span><code>${cru}</code></button>`;
    };
    const itens = (r?.itens ?? []).map((p) => `<li><b>${P.item(p.registro + 1, d!.jsonl)}</b>${lado(p, 0)}${lado(p, 1)}</li>`).join("");
    const [a, b] = schemaMudou(d!, m);
    const trecho = (classe: string, nome: string, x: string) => `<dt>${nome}</dt><dd class="${classe}">${x ? `<code>${codigo(x)}</code>` : P.semCampo}</dd>`;
    const schema = a || b ? `<section class="cmp-schema"><h3>${P.schema}</h3><dl>${trecho("antes", P.antes, a)}${trecho("agora", P.agora, b)}</dl></section>` : "";
    const prova = provaDe();
    prova.hidden = false;
    prova.setAttribute("aria-busy", String(sub === P.procurando));
    prova.innerHTML = `<header><h2>${frase(tituloMudanca(m, T))}</h2><p>${escAtributo(sub)}</p></header>` +
      (itens ? `<ol class="pares">${itens}</ol>` : "") + schema +
      `<footer><button class="btn forte" type="button" data-copiar><svg class="i" aria-hidden="true"><use href="#copy"/></svg><span aria-live="polite">${P.copiar}</span></button></footer>`;
  }
  /** Código em várias linhas: `visivel` mostra a quebra como símbolo, então vai linha a linha. */
  const codigo = (x: string) => x.split("\n").map(visivel).join("\n");

  const noTrecho = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>("[data-q]");
  el.addEventListener("click", (e) => {
    const alvo = e.target as HTMLElement;
    const q = noTrecho(e);
    // Arrastar para copiar a frase não é clique.
    if (q) return void (getSelection()?.isCollapsed !== false && escolher(Number(q.dataset.q)));
    const linha = alvo.closest<HTMLElement>("[data-linha]");
    if (linha) return o.abrir(par[1], Number(linha.dataset.linha), 0);
    const i = alvo.closest<HTMLElement>("[data-lado]");
    if (i) return o.abrir(par[Number(i.dataset.lado) as 0 | 1], Number(i.dataset.l), Number(i.dataset.b));
    const copiar = alvo.closest<HTMLElement>("[data-copiar]");
    if (!copiar || !d) return;
    const dizer = (msg: string) => {
      const rotulo = copiar.querySelector("span")!;
      rotulo.textContent = msg;
      clearTimeout(volta);
      volta = window.setTimeout(() => (rotulo.textContent = P.copiar), 2000);
    };
    copiarTexto(d.schemas[1]).then(() => dizer(P.copiado), () => dizer(P.naoCopiou));
  });
  el.addEventListener("keydown", (e) => {
    const q = noTrecho(e);
    if (q && (e.key === "Enter" || e.key === " ") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      return void escolher(Number(q.dataset.q));
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-lado]");
    if (!b) return;
    const todos = [...el.querySelectorAll<HTMLElement>("[data-lado]")];
    const i = todos.indexOf(b);
    const para = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: todos.length - 1 } as Record<string, number>)[e.key];
    if (para === undefined) return;
    e.preventDefault();
    if (!todos[para]) return;
    b.tabIndex = -1;
    todos[para].tabIndex = 0;
    todos[para].focus();
  });

  return {
    mostrar,
    /** Saiu da vista ou trocou de par: a resposta em voo não vale mais. */
    parar(): void {
      pedido++;
      clearTimeout(espera);
      o.destacar(null);
    },
  };
}
