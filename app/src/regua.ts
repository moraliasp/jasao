// Coluna de solo: o arquivo inteiro em pé, à esquerda de todas as visões. A largura de cada camada é
// a proporção do formato naquele trecho; corte ondulado é linha quebrada; a moldura é o que a lista
// mostra. Num JSON único, a altura é o tamanho de cada parte do topo. O Rust guarda uma marca por
// registro (`nucleo::regua`) e manda as somas; a geometria está em `camadas.ts`. É SVG com as cores
// em variáveis CSS: trocar de tema não redesenha nada.
import { agrupar, emEstratos, empilhar, estratos, graduacao, misturas, quantasFaixas, type Faixa, type Marca, type Partes } from "./camadas";
import { chamar } from "./doc";
import { t } from "./i18n";
import { maisPerto, type Origem } from "./jq";
import { escAtributo as esc } from "./texto";
import type { Destaque } from "./vistaRelatorio";

export interface Legenda { campo: string; variantes: [string, number][]; outros: number }
interface Camadas { faixas: Faixa[]; invalidas: Marca[]; vazias: Marca[] }
interface Andamento { legenda: Legenda | null; coloriu: boolean; partes: Partes | null }

const OUTROS = 5;
const MIN_JANELA = 8; // px: altura mínima da moldura
const PERTO = 18; // px: quebradas mais próximas que isto viram um rótulo só
const MUITOS = 24; // cortes: acima disto, um fino por grupo e rótulos mais afastados
const MARCAS = 1_000; // registros por pedido de marcas (= MAX_JANELA do Rust)
const INTERVALO = 200; // ms entre releituras durante a varredura

export interface Opcoes {
  /** Rola a visão até o registro `r` (arraste e teclado). */
  ir(r: number): void;
  /** Seleciona o registro `r` (clique no número de uma quebrada). */
  selecionar(r: number): void;
  /** Abre a parte do JSON único que começa no `byte` da `linha`. */
  abrirParte(linha: number, byte: number): void;
  /** As marcas de registros visíveis chegaram: redesenhar os pontos de cor. */
  marcasChegaram(): void;
  fmt(n: number): string;
}

/** Texturas: cada formato se distingue também sem a cor. */
const TEXTURAS = `<defs>${[
  ["1", '<path d="M1 4h5M8 9h5"/>'],
  ["2", '<circle cx="3" cy="3" r=".9"/><circle cx="10" cy="9" r=".9"/>'],
  ["3", '<path d="M0 13 13 0"/>'],
  ["4", '<path d="M0 5q3.2-4 6.5 0t6.5 0"/>'],
].map(([i, d]) => `<pattern id="tx${i}" width="13" height="13" patternUnits="userSpaceOnUse">${d}</pattern>`).join("")}</defs>`;

/** Camada com a textura por cima (neutro e outros ficam lisos). */
const camada = (cor: number, d: string) =>
  `<path class="k${cor}" d="${d}"/>${cor >= 1 && cor <= 4 ? `<path class="t${cor}" d="${d}" fill="url(#tx${cor})"/>` : ""}`;

/** Onda de um corte, na largura `w`, centrada em `y`. */
const ONDA = [[0.15, -3], [0.29, 2], [0.47, -2], [0.62, 2], [0.82, -3], [1.03, 1]];
const onda = (w: number, y: number) => `M-2 ${y.toFixed(1)}${ONDA.map(([x, dy]) => `L${(x * w).toFixed(1)} ${(y + dy).toFixed(1)}`).join("")}`;

export function criarRegua(el: HTMLElement, o: Opcoes) {
  el.innerHTML = `<div class="grad" aria-hidden="true"></div><div class="nucleo"><svg aria-hidden="true">${TEXTURAS}<g></g></svg><svg class="foco" aria-hidden="true"></svg><svg class="achados" aria-hidden="true"></svg><div class="janela"></div></div><div class="rotulos"></div>`;
  const gradEl = el.querySelector<HTMLElement>(".grad")!;
  const nucleoEl = el.querySelector<HTMLElement>(".nucleo")!;
  const camadasEl = el.querySelector<SVGGElement>("g")!;
  const achadosEl = el.querySelector<SVGElement>(".achados")!;
  const focoEl = el.querySelector<SVGElement>(".foco")!;
  const janelaEl = el.querySelector<HTMLElement>(".janela")!;
  const rotulosEl = el.querySelector<HTMLElement>(".rotulos")!;

  let registros = 0; // linhas da coluna: as do arquivo, também com o resultado de um filtro aberto
  let origem: Origem | null = null; // resultado de filtro: a lista mostra estes, a coluna segue no arquivo
  let modo: "vazio" | "registros" | "partes" = "vazio";
  let geracao = 0; // muda a cada arquivo: resposta velha não pinta
  let legenda: Legenda | null = null;
  let coloriu = false;
  let camadas: Camadas | null = null;
  let partes: Partes | null = null;
  let ultima = 0; // hora da última leitura durante a varredura
  let espera: number | null = null;
  let janela: [number, number] = [0, 0];
  let marcas: { inicio: number; valores: number[] } | null = null;
  let pedidoMarcas: number | null = null;
  let busca = false; // mostra os achados da busca
  let lendoBusca = false;
  let deNovo = false;
  let destaque: Destaque | null = null; // o que a prova do relatório acende

  /** Posição na lista → linha da coluna, e a volta. */
  const naColuna = (r: number) => origem?.linhas[Math.min(r, origem.linhas.length - 1)] ?? r; // sem resultados não há posição a traduzir
  const naLista = (l: number) => (origem ? Math.max(0, maisPerto(origem.linhas, l)) : l);
  const altura = () => nucleoEl.clientHeight;
  const largura = () => nucleoEl.clientWidth;
  /** Número que cabe ao lado da coluna: exato até 999.999, depois `1,5 mi`. */
  const curto = (n: number) =>
    n < 1e6 ? o.fmt(n) : new Intl.NumberFormat(document.documentElement.lang, { notation: "compact", maximumFractionDigits: 1 }).format(n);

  // ---- Arquivo de registros. ----

  function desenharRegistros(): void {
    if (!camadas) return;
    const [w, h] = [largura(), altura()];
    const { faixas, invalidas, vazias } = camadas;
    const y = (r: number) => ((r + 0.5) / registros) * h;
    let s = "";
    if (emEstratos(registros)) {
      const alto = h / Math.max(1, faixas.length);
      for (const [cor, a, b] of estratos(faixas)) s += camada(cor, `M0 ${a * alto}H${w}V${b * alto}H0Z`);
    } else for (const { cor, d } of misturas(faixas, w, h)) s += camada(cor, d);
    const corte = (lista: Marca[], classe: string) =>
      grupos(lista, h, 0).map((g) => `<path class="${classe}${lista.length > MUITOS ? " fino" : ""}" d="${onda(w, g.y)}"/>`).join("");
    camadasEl.innerHTML = s + corte(vazias, "vz") + corte(invalidas, "qb");

    gradEl.innerHTML = graduacao(registros, h)
      .map((l) => `<span style="top:${y(l - 1).toFixed(1)}px">${curto(l)}</span>`)
      .join("");
    desenharQuebradas(h);
    desenharJanela();
  }

  /** Com muitas marcas, corte e rótulo ficam um a cada `2 * PERTO`, para as camadas aparecerem. */
  const grupos = (lista: Marca[], h: number, perto: number) =>
    agrupar(lista, registros, h, lista.length > MUITOS ? 2 * PERTO : perto);

  /** Um botão por grupo de quebradas. O que já existia fica, para não perder o foco do teclado. */
  function desenharQuebradas(h: number): void {
    const antes = new Map([...rotulosEl.children].map((b) => [(b as HTMLElement).dataset.r, b as HTMLElement]));
    for (const g of grupos(camadas!.invalidas, h, PERTO)) {
      const chave = String(g.primeiro);
      let b = antes.get(chave);
      antes.delete(chave);
      if (!b) {
        b = document.createElement("button");
        (b as HTMLButtonElement).type = "button";
        b.className = "quebrada";
        b.dataset.r = chave;
        rotulosEl.append(b);
      }
      b.style.top = `${g.y.toFixed(1)}px`;
      const numero = curto(g.primeiro + 1);
      const mais = g.quantas > 1 ? ` +${curto(g.quantas - 1)}` : "";
      b.textContent = numero.length + mais.length <= 7 ? numero + mais : numero;
      b.title = t.regua.invalidas(g.quantas, o.fmt(g.primeiro + 1));
      b.setAttribute("aria-label", b.title);
    }
    for (const b of antes.values()) b.remove();
  }

  function desenharJanela(): void {
    const h = altura();
    if (modo !== "registros" || !registros || !h) return;
    const [a, b] = janela;
    const alto = Math.min(h, Math.max(MIN_JANELA, ((b - a + 1) / registros) * h));
    janelaEl.style.transform = `translateY(${Math.min((a / registros) * h, h - alto)}px)`;
    janelaEl.style.height = `${alto}px`;
    el.setAttribute("aria-valuemin", "1");
    el.setAttribute("aria-valuemax", String(registros));
    el.setAttribute("aria-valuenow", String(a + 1));
    el.setAttribute("aria-valuetext", t.regua.faixa(o.fmt(a + 1), o.fmt(b + 1), o.fmt(registros)));
  }

  /** O que há na altura `y`: as linhas do trecho e quantas são de cada formato. */
  function dica(y: number): string {
    const k = camadas?.faixas.length ?? 0;
    if (!k || y < 0) return "";
    const i = Math.min(k - 1, Math.floor((y / altura()) * k));
    const [a, b] = [Math.floor((i * registros) / k) + 1, Math.floor(((i + 1) * registros) / k)];
    const nomes = legenda?.variantes.map((v) => v[0]) ?? [];
    const conta = camadas!.faixas[i]
      .map((n, c) => [n, c === OUTROS ? t.regua.outros : c ? nomes[c - 1] : t.regua.semFormato] as const)
      .filter(([n]) => n > 0)
      .sort((x, z) => z[0] - x[0]);
    const cabeca = a === b ? t.linha(o.fmt(a)) : t.regua.faixa(o.fmt(a), o.fmt(b), o.fmt(registros));
    return [cabeca, ...(legenda ? conta.map(([n, nome]) => `${nome}: ${o.fmt(n)}`) : [])].join("\n");
  }

  // ---- JSON único. ----

  function desenharPartes(): void {
    gradEl.innerHTML = "";
    if (!partes) return void (camadasEl.innerHTML = camada(0, `M0 0H${largura()}V${altura()}H0Z`));
    const [w, h] = [largura(), altura()];
    const borda = (y: number) => `M0 ${y.toFixed(1)}q${w / 4} -4 ${w / 2} 0t${w / 2} 0`;
    const itens = empilhar(partes, h);
    const fim = itens.length ? itens[itens.length - 1].y + itens[itens.length - 1].h : 0;
    // JSON de um valor só (ou objeto vazio): uma camada lisa.
    let s = itens.length || partes.resto ? "" : camada(0, `M0 0H${w}V${h}H0Z`);
    for (const { cor, y, h: alto } of itens) {
      s += camada(cor, `${y ? borda(y) : `M0 0H${w}`}V${(y + alto + 4).toFixed(1)}H0Z`);
      if (y) s += `<path class="div" d="${borda(y)}"/>`;
    }
    if (partes.resto) s += `<path class="resto" d="M0 ${fim}H${w}V${h}H0Z"/><path class="qb" d="${onda(w, fim)}"/>`;
    camadasEl.innerHTML = s;
    rotulosEl.innerHTML =
      itens
        .map(({ parte: p, y, h: alto, pct }) => {
          const tamanho = pct < 1 ? "<1%" : `${Math.round(pct)}%`;
          const nome = p.nome ?? t.regua.pequenas(p.n, o.fmt(p.n));
          const texto = p.nome !== null && alto >= 34 ? `<b>${esc(nome || '""')}</b><span>${tamanho}</span>` : "";
          return `<button type="button" class="parte" data-l="${p.linha}" data-b="${p.byte}" title="${esc(`${nome}, ${tamanho}`)}" aria-label="${esc(`${nome}, ${tamanho}`)}" style="top:${y.toFixed(1)}px;height:${Math.max(4, alto).toFixed(1)}px">${texto}</button>`;
        })
        .join("") + (partes.resto ? `<span class="aqui" style="top:${Math.min(fim, h - 10).toFixed(1)}px">${esc(t.regua.quebrou)}</span>` : "");
  }

  const desenhar = () => {
    if (!altura()) return;
    if (modo === "registros") desenharRegistros();
    else if (modo === "partes") desenharPartes();
    desenharDestaque();
  };

  // ---- Destaque da prova. ----

  /** Altura em que começa o registro `r`. Numa lista JSON, cada camada tem `n` itens. */
  function alturaDoRegistro(r: number): number {
    const h = altura();
    if (modo !== "partes" || !partes) return (r / Math.max(1, registros)) * h;
    let antes = 0;
    for (const { parte: p, y, h: alto } of empilhar(partes, h)) {
      if (r < antes + p.n) return y + ((r - antes) / p.n) * alto;
      antes += p.n;
    }
    return h;
  }

  /** O relatório de um resultado fala em posições da lista. */
  function naOrigem(d: Destaque | null): Destaque | null {
    if (!d || !origem) return d;
    if ("registros" in d) return { ...d, registros: d.registros.map(naColuna) };
    return "faixa" in d ? { ...d, faixa: [naColuna(d.faixa[0]), naColuna(d.faixa[1])] } : d;
  }

  /** Apaga as camadas e deixa aceso só o que a prova aponta: traços, um trecho, uma camada ou uma parte. */
  function desenharDestaque(): void {
    const d = naOrigem(destaque);
    const [w, h] = [largura(), altura()];
    delete el.dataset.cor;
    focoEl.innerHTML = "";
    if (!d || !h) return;
    if ("cor" in d) return void (el.dataset.cor = String(d.cor));
    const veu = (y0: number, y1: number) => (y1 > y0 ? `<path class="veu" d="M0 ${y0.toFixed(1)}H${w}V${y1.toFixed(1)}H0Z"/>` : "");
    if ("registros" in d) {
      const tracos = d.registros.map((r) => {
        const [a, b] = [alturaDoRegistro(r), alturaDoRegistro(r + 1)];
        const alto = Math.max(2, b - a);
        return `M0 ${Math.max(0, Math.min(h - alto, (a + b - alto) / 2)).toFixed(1)}h${w}v${alto.toFixed(1)}h-${w}z`;
      });
      focoEl.innerHTML = `${veu(0, h)}<path d="${tracos.join("")}"/>`;
      return;
    }
    let trecho: [number, number] | null = null;
    if ("faixa" in d) trecho = [alturaDoRegistro(d.faixa[0]), alturaDoRegistro(d.faixa[1] + 1)];
    else {
      const p = partes && empilhar(partes, h).find((x) => x.parte.nome === d.parte);
      if (p) trecho = [p.y, p.y + p.h];
    }
    if (trecho) focoEl.innerHTML = veu(0, trecho[0]) + veu(trecho[1], h);
  }

  // ---- Leitura. ----

  /** Trechos da coluna (de `k`) com resultado do filtro. */
  function deResultados(k: number): number[] {
    const com = new Set<number>();
    for (const l of origem!.linhas) com.add(Math.floor((l * k) / registros));
    return [...com];
  }

  /** Achados da busca, ou os resultados do filtro se não há busca: um traço na borda esquerda por trecho com achado. Pedido que chega durante
   * uma leitura vira mais uma leitura no fim dela (a última sempre pinta). */
  async function lerBusca(): Promise<void> {
    if (lendoBusca) return void (deNovo = true);
    lendoBusca = true;
    const g = geracao;
    const h = altura();
    const k = Math.max(1, Math.floor(h / 2));
    try {
      const lista =
        modo !== "registros" || !h ? []
        : busca ? await chamar<number[]>("regua_busca", { k })
        : origem ? deResultados(k)
        : [];
      if (g !== geracao) return;
      const alto = h / k;
      achadosEl.innerHTML = lista.map((i) => `<path d="M0 ${((i + 0.5) * alto).toFixed(1)}h9"/>`).join("");
    } finally {
      lendoBusca = false;
      if (deNovo) {
        deNovo = false;
        void lerBusca();
      }
    }
  }

  async function ler(): Promise<void> {
    void lerBusca();
    if (modo !== "registros") return desenhar();
    const g = geracao;
    const c = await chamar<Camadas>("regua", { k: quantasFaixas(registros) });
    if (g !== geracao) return;
    camadas = c;
    desenhar();
  }

  /** Durante a varredura: no máximo uma leitura a cada `INTERVALO`. */
  function lerLogo(): void {
    if (espera !== null) return;
    const falta = Math.max(0, INTERVALO - (performance.now() - ultima));
    espera = window.setTimeout(() => {
      espera = null;
      ultima = performance.now();
      void ler();
    }, falta);
  }

  // ---- Arraste, clique e teclado. ----
  const registroEm = (y: number) => Math.floor((y / altura()) * registros);
  const alturaDe = (e: PointerEvent) => e.clientY - nucleoEl.getBoundingClientRect().top;
  const centrar = (r: number) => {
    if (origem) return o.ir(naLista(Math.max(0, r)));
    const meio = Math.floor((janela[1] - janela[0]) / 2);
    o.ir(Math.max(0, Math.min(registros - 1, r - meio)));
  };
  let arrastando = false;
  rotulosEl.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (b?.dataset.r) o.selecionar(naLista(Number(b.dataset.r)));
    else if (b?.dataset.b) o.abrirParte(Number(b.dataset.l), Number(b.dataset.b));
  });
  nucleoEl.addEventListener("pointerdown", (e) => {
    if (modo !== "registros" || e.button !== 0) return;
    arrastando = true;
    nucleoEl.setPointerCapture(e.pointerId);
    centrar(registroEm(alturaDe(e)));
    el.focus({ preventScroll: true });
    e.preventDefault(); // senão o navegador tira o foco logo depois
  });
  nucleoEl.addEventListener("pointermove", (e) => {
    if (modo !== "registros") return;
    if (arrastando) centrar(registroEm(alturaDe(e)));
    else nucleoEl.title = dica(alturaDe(e));
  });
  const soltar = () => (arrastando = false);
  nucleoEl.addEventListener("pointerup", soltar);
  nucleoEl.addEventListener("pointercancel", soltar);
  el.addEventListener("keydown", (e) => {
    if (modo !== "registros" || e.target !== el) return;
    const pagina = Math.max(1, janela[1] - janela[0]);
    const passo = Math.max(pagina, Math.floor(registros / 10));
    const a = janela[0];
    const destino = ({
      ArrowDown: a + pagina, ArrowRight: a + pagina, ArrowUp: a - pagina, ArrowLeft: a - pagina,
      PageDown: a + passo, PageUp: a - passo, Home: 0, End: registros - 1 - pagina,
    } as Record<string, number>)[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    o.ir(naLista(Math.max(0, Math.min(registros - 1, destino))));
  });
  new ResizeObserver(() => {
    desenhar();
    void lerBusca();
  }).observe(nucleoEl);

  async function pedirMarcas(inicio: number): Promise<void> {
    if (pedidoMarcas === inicio) return;
    pedidoMarcas = inicio;
    const g = geracao;
    try {
      const valores = await chamar<number[]>("marcas", { inicio, quantidade: MARCAS });
      if (g === geracao) marcas = { inicio, valores };
    } finally {
      if (pedidoMarcas === inicio) pedidoMarcas = null;
    }
    if (g === geracao) o.marcasChegaram();
  }

  /** Papel de acessibilidade: posição no arquivo, ou grupo de botões no JSON único. */
  function vestir(): void {
    el.dataset.modo = modo;
    el.classList.toggle("lendo", modo === "partes" ? !partes : modo === "registros" && !coloriu);
    nucleoEl.title = "";
    for (const a of ["role", "tabindex", "aria-orientation", "aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"]) el.removeAttribute(a);
    if (modo === "vazio") return;
    el.setAttribute("role", modo === "registros" ? "slider" : "group");
    el.setAttribute("aria-label", modo === "registros" ? t.regua.rotulo : t.regua.partes);
    if (modo === "registros") {
      el.tabIndex = 0;
      el.setAttribute("aria-orientation", "vertical");
    }
  }

  return {
    /** Arquivo novo: camada neutra até a cor (ou as partes) chegar. `de`: o que abriu é o
     * resultado de um filtro, e a coluna continua mostrando o arquivo de onde ele veio. */
    abrir(n: number, novo: "vazio" | "registros" | "partes", de: Origem | null = null): void {
      geracao++;
      origem = de;
      registros = origem?.total ?? n;
      el.classList.toggle("filtrada", !!origem);
      modo = novo === "registros" && !registros ? "vazio" : novo;
      legenda = null;
      coloriu = false;
      camadas = null;
      partes = null;
      marcas = null;
      destaque = null;
      desenharDestaque();
      camadasEl.innerHTML = gradEl.innerHTML = rotulosEl.innerHTML = achadosEl.innerHTML = "";
      vestir();
      void ler();
    },
    /** Aviso da varredura: quebradas novas, as partes e, no fim da 2ª passada, a cor. */
    andamento(p: Andamento): void {
      if (modo === "partes") {
        if (!p.partes || partes) return;
        partes = p.partes;
        vestir();
        return desenhar();
      }
      if (modo !== "registros") return;
      if (p.coloriu && !coloriu) {
        coloriu = true;
        legenda = p.legenda;
        marcas = null; // as de antes não tinham cor
        vestir();
        void ler();
        o.marcasChegaram();
      } else if (!coloriu) lerLogo();
    },
    /** Registros visíveis agora (base 0, inclusivo). */
    /** Sem registro na tela (filtro sem resultado) não há trecho a marcar. */
    semJanela(sem: boolean): void {
      janelaEl.hidden = sem;
    },
    janela(a: number, b: number): void {
      janela = [naColuna(a), naColuna(Math.max(a, b))];
      desenharJanela();
    },
    /** O que a prova aberta no relatório aponta; `null` volta ao normal. */
    destacar(d: Destaque | null): void {
      destaque = d;
      desenharDestaque();
    },
    /** Em quantos pedaços os traços de uma prova cabem. */
    faixas: () => Math.max(1, Math.floor(altura() / 2)),
    /** Busca mudou: `ativa` liga ou desliga os traços dos achados. */
    busca(ativa: boolean): void {
      busca = ativa;
      void lerBusca();
    },
    /** Classe do ponto de cor do registro `r` ("" sem cor), pedindo as marcas se faltarem. */
    ponto(r: number): string | null {
      if (modo !== "registros" || !legenda) return null;
      if (!marcas || r < marcas.inicio || r >= marcas.inicio + marcas.valores.length) {
        if (pedidoMarcas === null) void pedirMarcas(Math.max(0, r - MARCAS / 2));
        return "";
      }
      const m = marcas.valores[r - marcas.inicio];
      return m >= 1 && m <= OUTROS ? `c${m}` : "";
    },
  };
}
