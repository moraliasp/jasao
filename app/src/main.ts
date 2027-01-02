// Tela Valores: Árvore e Texto sobre a mesma seleção. O Rust guarda o arquivo e a lista plana
// de linhas visíveis; aqui só se pede a janela que cabe na tela (o resto não existe no DOM).
// Cada aba de arquivo é um documento no Rust; as variáveis abaixo são as da aba ativa, guardadas
// na aba ao sair dela e trazidas de volta ao voltar (ver `ativar`).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ask } from "@tauri-apps/plugin-dialog";
import { andar, areaDe, AREAS, ORDEM, vistaDa, type Area, type Modo, type Ultimas } from "./areas";
import { aposFechar, ciclo, EXTENSOES, naoVistas, nomes, porAtalho, posicaoNova, triar } from "./abas";
import { chamar, docAtivo, usarDoc } from "./doc";
import { criarBusca } from "./busca";
import { abrirLinkDe, criarDetalhe, selo } from "./detalhe";
import { EXEMPLOS, nomeExemplo } from "./exemplos";
import { detalhe as detalheE, type Estrutura, faceta, type ItemE, itens as itensEstrutura, type Perfil } from "./estrutura";
import { contagemArquivo, erroDoRust, type Motivo, t, tamanho, tecla } from "./i18n";
import type { Partes } from "./camadas";
import { criarRegua, type Legenda } from "./regua";
import { type Acao, type Laudo, laudoHtml } from "./laudo";
import { espaco, geometria as geo, inteiras, mostrarLinha as mostrarEm, rolarPara } from "./rolagem";
import { criarCampo } from "./campo";
import { criarConsulta } from "./consulta";
import { criarResultado } from "./resultado";
import { lerOrigem, maisPerto, type Origem } from "./jq";
import type { Relatorio } from "./relatorio";
import { criarRecentes } from "./recentes";
import { criarExportar } from "./exportar";
import { criarSalvarComo } from "./salvarComo";
import { criarDiff } from "./vistaDiff";
import { criarRelatorio } from "./vistaRelatorio";
import { type Alvo, criarGrade, type Filtragem, type Ordenacao } from "./grade";
import { rotuloFiltro } from "./tabela";
import { copiar as copiarNo, criarMenu, FORMATOS, type Formato } from "./copiar";
import {
  decodificar,
  escAtributo,
  icone,
  type JanelaTexto,
  marcado,
  resumir,
  semInvisiveis,
  linhaHtml as textoHtml,
  visivel,
} from "./texto";

type Tipo = "objeto" | "lista" | "texto" | "numero" | "booleano" | "nulo" | "erro";
interface Linha {
  registro: number;
  prof: number;
  chave: string | null;
  pos: number;
  tipo: Tipo;
  previa: string;
  erro: { byte: number; motivo: Motivo } | null;
  filhos: number;
  irmaos: number;
  expansivel: boolean;
  aberto: boolean;
  omitidos: number; // filhos fora da árvore pelo teto de nós do registro
  faixa: [number, number];
  mascarado: boolean; // valor (ou parte) com cara de segredo: sai mascarado
}

const ALTURA = 26; // px por linha; igual ao CSS de .row
const ALTURA_TEXTO = 20; // px por linha do Texto; igual ao CSS de .tl
const BLOCO = 300; // linhas por pedido ao Rust

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const arvore = $("arvore");
const alto = $("alto");
const linhasEl = $("linhas");
const status = $("status");
const avisar = (m: string) => void (status.textContent = m);
const detalhe = criarDetalhe($("detalhe"), avisar, () => requestAnimationFrame(() => mostrarLinha(sel)));
const migalhas = $("migalhas");
const copiar = $<HTMLButtonElement>("copiar");
const textoEl = $("texto");
const textoAlto = $("texto-alto");
const textoLinhas = $("texto-linhas");
const verFormatado = $<HTMLButtonElement>("ver-formatado");
/** As três áreas do topo; `vistas` são as abas dentro delas (Comparar só tem uma, sem aba própria). */
const areas = { relatorio: $("area-relatorio"), registros: $("area-registros"), comparar: $("area-comparar") };
const vistas = { resumo: $("aba-resumo"), estrutura: $("aba-estrutura"), exportar: $("aba-exportar"), tabela: $("aba-tabela"), arvore: $("aba-arvore"), texto: $("aba-texto") };
const fmt = (n: number) => n.toLocaleString(t.lang);
const esc = escAtributo;

let total = 0; // linhas visíveis
let registros = 0;
let sel = 0;
let versao = 0; // muda a cada expandir/recolher/abrir: janela antiga deixa de valer
let cache: { inicio: number; linhas: Linha[] } | null = null;
let pedido: number | null = null; // início do pedido em voo
let modo: Modo = "arvore";
let atual: Linha | undefined; // linha da seleção; Texto e rodapé leem daqui
let texto: JanelaTexto | null = null;
let pedidoTexto: number | null = null;
let alvo = 0; // registro pedido pelo teclado no Texto, antes da resposta chegar
let selecao = 0; // descarta resposta de seleção mais velha que a última pedida
let irN = 0; // descarta resposta de arraste na régua mais velha que a última
const estruturaEl = $("estrutura");
const estruturaLinhas = $("estrutura-linhas");
let estr: ItemE[] | null = null; // null: ainda não pedida (ou a inferência não acabou)
let selE = 0;
let registrosE = 0;
const perfilEl = $("estrutura-perfil");
let perfilDe = ""; // documento, geração e caminho do perfil mostrado (ou pedido)
let esperaPerfil: number | undefined;
let perfilAtual: Perfil | null = null; // o que o painel mostra (as facetas filtram por ele)
const tabelaEl = $("tabela");
const grade = criarGrade(tabelaEl, {
  linha: (r) => noArquivo(r),
  geracao: () => resumo?.geracao,
  inferiu: () => !!resumo?.tabelou,
  revelar: (linha, byte) => {
    trocarModo("arvore");
    void revelar(linha, byte).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
  },
  mudou: () => {
    // "Sugerido" abriu um modo antes de saber se a Tabela serve: a resposta chegou, vai ao sugerido de fato.
    if (palpite && grade.disponivel() !== null) {
      palpite = false;
      if (sugerido() !== modo) trocarModo(sugerido());
    }
    desenharSugestao(); // a Tabela passou a servir (ou não): o motivo no rodapé muda
    if (modo === "tabela") rodape();
  },
  erro: (erro) => (status.textContent = `${t.erro}: ${erro}`),
  fmt: (n) => fmt(n),
});

const faixa = $("faixa");
const regua = criarRegua($("regua"), {
  ir: async (r) => {
    if (semRegistros()) trocarModo("arvore");
    if (modo === "texto") return rolarPara(textoEl, r, registros, ALTURA_TEXTO);
    const n = ++irN;
    const v = await chamar<number | null>("ir_para", { registro: r });
    if (v !== null && n === irN) rolarPara(arvore, v, total, ALTURA);
  },
  selecionar: (r) => void focarRegistro(r),
  abrirParte: (linha, byte) => void irAoAchado(linha, byte).catch((erro) => (status.textContent = `${t.erro}: ${erro}`)),
  marcasChegaram: () => agendar(),
  fmt: (n) => fmt(n),
});

const exportarEl = $("exportar");
const diffEl = $("diff");
const relatorioEl = $("relatorio");
const visaoAtual = () => ({ resumo: relatorioEl.querySelector<HTMLElement>(".rel-texto")!, texto: textoEl, estrutura: estruturaEl, tabela: tabelaEl, exportar: exportarEl, diff: diffEl, arvore })[modo];
/** Visão sem linha de registro (Resumo, Estrutura, Tabela, Exportar, Diff): achado e "ir para registro" vão para a Árvore. */
const semRegistros = () => modo === "resumo" || modo === "estrutura" || modo === "tabela" || modo === "exportar" || modo === "diff";
const relatorio = criarRelatorio(relatorioEl, {
  nome: () => nomesDasAbas()[ativa] ?? "",
  filtrado: () => {
    const a = abaAtiva();
    return !!a?.arquivo && a.caminho !== a.arquivo;
  },
  cores: () => resumo?.legenda?.variantes.map((v) => v[0]) ?? [],
  faixas: () => regua.faixas(),
  destacar: (d) => regua.destacar(d),
  abrir: (linha, byte) => void irAoAchado(linha, byte).catch((erro) => (status.textContent = `${t.erro}: ${erro}`)),
  filtrar: (alvo, campo) => void filtrarRegistros(alvo, rotuloFiltro(campo, t)).catch((erro) => (status.textContent = `${t.erro}: ${erro}`)),
});
const exportar = criarExportar(exportarEl, {
  fmt: (n) => fmt(n),
  icone: (id) => icone(id),
  nome: () => nomesDasAbas()[ativa] ?? "",
  avisar: (msg) => void (status.textContent = msg),
  erro: (e) => erroAoAbrir(e),
});
const diff = criarDiff(diffEl, {
  fmt: (n) => fmt(n),
  icone: (id) => icone(id),
  abas: () => {
    const n = nomesDasAbas();
    return lista.flatMap((a, i) => (a.doc === null ? [] : [{ doc: a.doc, nome: n[i], caminho: a.caminho }]));
  },
  avisar: (msg) => void (status.textContent = msg),
  erro: (e) => erroAoAbrir(e),
  abrir: async (caminhos) => {
    const docs: (number | null)[] = [];
    for (const c of caminhos) docs.push((await abrirEmAba(c)) ? (lista.find((a) => a.arquivo === c)?.doc ?? null) : null);
    return docs;
  },
  faixas: () => regua.faixas(),
  destacar: (registros) => regua.destacar(registros && { registros }),
  irPara: (doc, linha, byte) => {
    const i = lista.findIndex((a) => a.doc === doc);
    if (i < 0) return;
    if (i !== ativa) ativar(i);
    void irAoAchado(linha, byte).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
  },
  irParaDiff: () => trocarModo("diff"),
  abrirOutro: () => void compararCom(abrirDialogo),
});

const busca = criarBusca($("busca") as HTMLFormElement, {
  ir: irAoAchado,
  mudou: () => {
    regua.busca(busca.ativa());
    agendar();
  },
  voltar: () => visaoAtual().focus(),
  fmt: (n) => fmt(n),
});

/** Registros visíveis (base 0, inclusivo): retângulo da régua e "linhas X–Y de N". */
function mostrarFaixa(a: number | undefined, b: number | undefined): void {
  if (a === undefined || b === undefined) return;
  regua.janela(a, b);
  faixa.textContent = origem() ? t.regua.resultados(fmt(a + 1), fmt(b + 1), fmt(registros)) : registros > 1 ? t.regua.faixa(fmt(a + 1), fmt(b + 1), fmt(registros)) : "";
}

const geometria = () => geo(arvore, total, ALTURA);

const linhaEm = (v: number): Linha | undefined =>
  cache && v >= cache.inicio ? cache.linhas[v - cache.inicio] : undefined;

async function pedir(primeira: number, cabem: number): Promise<void> {
  const inicio = Math.max(0, primeira - Math.floor((BLOCO - cabem) / 2));
  if (pedido === inicio) return;
  pedido = inicio;
  const v = versao;
  try {
    const linhas = await chamar<Linha[]>("linhas", { inicio, quantidade: BLOCO });
    if (v === versao) cache = { inicio, linhas };
  } catch (erro) {
    status.textContent = `${t.erro}: ${erro}`;
    return; // redesenhar pediria de novo, em laço
  } finally {
    if (pedido === inicio) pedido = null;
  }
  if (v === versao) desenhar();
}

function cobre(primeira: number, cabem: number): boolean {
  if (!cache) return false;
  const fim = Math.min(primeira + cabem, total);
  return primeira >= cache.inicio && fim <= cache.inicio + cache.linhas.length;
}

const plural = (n: number, [um, varios]: string[]) => `${fmt(n)} ${n === 1 ? um : varios}`;

/** Prévia com os achados da busca marcados (a prévia começa em `faixa[0]` do registro). */
const previa = (l: Linha) => marcado(l.previa, l.faixa[0], busca.marcas(l.registro));

function valor(l: Linha): string {
  if (l.erro) {
    const msg = `${t.byte(fmt(l.erro.byte))}: ${t.motivos[l.erro.motivo] ?? t.motivos.outro}`;
    return `<span class="err">${icone("alert")}<span>${esc(msg)}</span></span><span class="val dim">${previa(l)}</span>`;
  }
  if (l.tipo === "objeto" || l.tipo === "lista") {
    const n = plural(l.filhos, l.tipo === "objeto" ? t.campos : t.itens) +
      (l.omitidos ? ` · ${t.mostrando(fmt(l.filhos - l.omitidos))}` : "");
    const cru = l.prof === 0 && !l.aberto ? ` ${previa(l)}` : "";
    return `<span class="val dim">${n}${cru}</span>`;
  }
  return `<span class="val${l.tipo === "nulo" ? " dim" : ""}">${previa(l)}</span>`;
}

function chave(l: Linha): string {
  if (l.prof === 0) return t.linha(fmt(noArquivo(l.registro)));
  return l.chave === null ? String(l.pos) : l.chave === "" ? '""' : l.chave;
}

function linhaHtml(v: number, l: Linha | undefined): string {
  if (!l) return `<div class="row" aria-hidden="true"></div>`;
  const exp = l.expansivel
    ? `<span class="tg" data-tg aria-hidden="true">${icone(l.aberto ? "chev" : "right")}</span>`
    : '<span class="sp"></span>';
  return `<div class="row" id="l${v}" data-v="${v}" role="treeitem" aria-level="${l.prof + 1}"
    aria-selected="${v === sel}"${l.expansivel ? ` aria-expanded="${l.aberto}"` : ""}
    ${l.prof === 0 ? `aria-posinset="${l.registro + 1}" aria-setsize="${registros}"` : `aria-posinset="${l.pos + 1}" aria-setsize="${l.irmaos}"`}
    style="padding-left:${16 + l.prof * 20}px">${exp}${ponto(l.prof === 0 ? regua.ponto(l.registro) : null)}<span class="key">${visivel(chave(l))}</span>${valor(l)}${selo(l)}
    <button class="ib cp" type="button" tabindex="-1" data-cp aria-label="${esc(t.copiarCaminho)} ${esc(chave(l))}">${icone("copy")}</button></div>`;
}

const ponto = (c: string | null) => (c === null ? "" : `<i class="pt ${c}" aria-hidden="true"></i>`);

let quadro = 0;
function desenhar(): void {
  quadro = 0;
  if (modo === "texto") return desenharTexto();
  if (semRegistros()) return;
  alto.style.height = espaco(arvore, total, ALTURA);
  linhasEl.style.height = `${arvore.clientHeight}px`;
  const g = geometria();
  const { primeira, resto, cabem } = g;
  if (total && !cobre(primeira, cabem)) void pedir(primeira, cabem);
  const fim = Math.min(primeira + cabem, total);
  const [va, vb] = inteiras(g, total, ALTURA);
  mostrarFaixa(linhaEm(va)?.registro, linhaEm(vb)?.registro);
  let html = "";
  for (let v = primeira; v < fim; v++) html += linhaHtml(v, linhaEm(v));
  linhasEl.innerHTML = html || (resumo && !registros ? `<p class="vazio">${origem() ? t.consulta.nenhum : t.vazio}</p>` : "");
  (linhasEl.firstElementChild as HTMLElement | null)?.style.setProperty("margin-top", `${-resto}px`);
  atual = linhaEm(sel);
  if (document.getElementById(`l${sel}`)) arvore.setAttribute("aria-activedescendant", `l${sel}`);
  else arvore.removeAttribute("aria-activedescendant");
  rodape();
}
const agendar = () => (quadro ||= requestAnimationFrame(desenhar));

let migalhasDe = ""; // doc:versão:linha das migalhas mostradas (vêm do Rust só para a seleção)

/** Migalhas do rodapé: o arquivo e depois o caminho da seleção. */
function migalhar(itens: string[]): void {
  const a = abaAtiva();
  const nome = a?.arquivo ? nomesDasAbas()[ativa] : "";
  migalhas.innerHTML = [nome, ...itens].filter(Boolean).map((x) => `<li>${visivel(x)}</li>`).join("");
}

/** Migalhas e botões do rodapé da seleção, iguais nas duas visões. */
function rodape(): void {
  mostrarResultado();
  if (modo === "resumo" || modo === "exportar" || modo === "diff") {
    faixa.textContent = ""; // sem linha visível para contar
    copiar.disabled = verFormatado.disabled = true; // o Exportar tem o próprio Copiar; o Diff não tem seleção
    migalhasDe = "";
    migalhar([]);
    return;
  }
  if (modo === "estrutura") {
    const it = estr?.[selE];
    copiar.disabled = !it;
    verFormatado.disabled = true;
    migalhar(it ? [it.caminho] : []);
    migalhasDe = "";
    void detalhe.mostrar("", undefined, 0);
    return;
  }
  if (modo === "tabela") {
    const c = grade.caminho();
    copiar.disabled = !c;
    verFormatado.disabled = true;
    migalhar(c ? [c] : []);
    migalhasDe = "";
    return;
  }
  copiar.disabled = !atual;
  verFormatado.disabled = !atual || atual.erro !== null;
  const de = atual ? `${docAtivo()}:${versao}:${sel}` : "";
  void detalhe.mostrar(de, atual, sel);
  if (de === migalhasDe) return;
  migalhasDe = de;
  if (!atual) return migalhar([]);
  const inicio = t.linha(fmt(noArquivo(atual.registro)));
  migalhar([inicio]);
  chamar<string[] | null>("migalhas", { v: sel })
    .then((m) => {
      if (migalhasDe === de) migalhar([inicio, ...(m ?? [])]);
    })
    .catch(() => {}); // doc fechado no meio: o próximo desenho refaz
}

const mostrarLinha = (v: number) => mostrarEm(arvore, v, total, ALTURA);

function mover(v: number): void {
  if (!total) return;
  sel = Math.max(0, Math.min(total - 1, v));
  mostrarLinha(sel);
  desenhar();
}

// ---- Texto: uma linha por registro, na ordem do arquivo. ----

const geoTexto = () => geo(textoEl, registros, ALTURA_TEXTO);

async function pedirTexto(primeira: number, cabem: number): Promise<void> {
  const inicio = Math.max(0, primeira - Math.floor((BLOCO - cabem) / 2));
  if (pedidoTexto === inicio) return;
  pedidoTexto = inicio;
  const v = versao;
  try {
    const j = decodificar(inicio, await chamar<ArrayBuffer>("texto", { inicio, quantidade: BLOCO }));
    if (v === versao) texto = j;
  } catch (erro) {
    status.textContent = `${t.erro}: ${erro}`;
    return; // redesenhar pediria de novo, em laço
  } finally {
    if (pedidoTexto === inicio) pedidoTexto = null;
  }
  if (v === versao && modo === "texto") desenharTexto();
}

function desenharTexto(): void {
  textoAlto.style.height = espaco(textoEl, registros, ALTURA_TEXTO);
  textoLinhas.style.height = `${textoEl.clientHeight}px`;
  const g = geoTexto();
  const { primeira, resto, cabem } = g;
  const fim = Math.min(primeira + cabem, registros);
  if (registros) mostrarFaixa(...inteiras(g, registros, ALTURA_TEXTO));
  if (registros && (!texto || primeira < texto.inicio || fim > texto.inicio + texto.linhas.length)) void pedirTexto(primeira, cabem);
  const digitos = String(origem()?.total ?? registros).length;
  let html = "";
  for (let r = primeira; r < fim; r++) {
    const i = texto ? r - texto.inicio : -1;
    const linha = texto && i >= 0 ? texto.linhas[i] : undefined;
    const marcado = atual?.registro === r;
    const p = regua.ponto(r);
    const corpo =
      linha === undefined ? ""
      : textoHtml(linha, texto!.tamanhos[i], marcado ? atual!.faixa : null, (n) => t.maisBytes(fmt(n)), busca.marcas(r));
    html += `<div class="tl" id="t${r}" data-r="${r}" role="option" aria-selected="${marcado}"
      aria-label="${esc(t.linha(fmt(noArquivo(r))))}"><span class="nl" style="width:${digitos + (p === null ? 2 : 4)}ch">${ponto(p)}${noArquivo(r)}</span><span class="tx">${corpo}</span></div>`;
  }
  textoLinhas.innerHTML = html || (resumo && !registros ? `<p class="vazio">${origem() ? t.consulta.nenhum : t.vazio}</p>` : "");
  (textoLinhas.firstElementChild as HTMLElement | null)?.style.setProperty("margin-top", `${-resto}px`);
  if (atual && document.getElementById(`t${atual.registro}`)) textoEl.setAttribute("aria-activedescendant", `t${atual.registro}`);
  else textoEl.removeAttribute("aria-activedescendant");
  rodape();
}

/** Seleciona a linha visível `v` da árvore a partir do Texto (o cache da árvore pode não cobri-la). */
async function selecionar(v: number, n = ++selecao): Promise<void> {
  const l = linhaEm(v) ?? (await chamar<Linha[]>("linhas", { inicio: v, quantidade: 1 }))[0];
  if (n !== selecao) return;
  sel = v;
  atual = l;
  if (atual) mostrarEm(textoEl, (alvo = atual.registro), registros, ALTURA_TEXTO);
  desenharTexto();
}

async function irParaRegistro(r: number): Promise<void> {
  const n = ++selecao; // senão a resposta de uma tecla anterior devolve `alvo` para trás
  alvo = Math.max(0, Math.min(registros - 1, r));
  const v = await chamar<number | null>("ir_para", { registro: alvo });
  if (v !== null && n === selecao) await selecionar(v, n);
}

/** Clique num trecho do Texto: abre a árvore até o valor daquele byte e seleciona. */
async function revelar(registro: number, byte: number): Promise<void> {
  const r = await chamar<[number, number] | null>("revelar", { registro, byte });
  if (!r) return;
  total = r[1];
  versao++; // a lista da árvore mudou
  cache = null;
  await selecionar(r[0]);
}

/** Achado da busca: abre a árvore até o byte e seleciona, nas duas visões. */
async function irAoAchado(registro: number, byte: number): Promise<void> {
  if (semRegistros()) trocarModo("arvore"); // achado é de registro: mostra na Árvore
  const r = await chamar<[number, number] | null>("revelar", { registro, byte });
  if (!r) return;
  total = r[1];
  if (modo === "texto") {
    versao++;
    cache = null;
    await selecionar(r[0]);
    // Linha longa: traz o achado atual para a vista na horizontal também.
    document.querySelector(`#t${registro} .ac.at`)?.scrollIntoView({ block: "nearest", inline: "center" });
  } else {
    sel = r[0];
    mostrarLinha(sel);
    await recarregar();
  }
}

async function teclaTexto(e: KeyboardEvent): Promise<void> {
  const r = alvo;
  const pagina = Math.max(1, geoTexto().cabem - 2);
  const acoes: Record<string, () => unknown> = {
    ArrowDown: () => irParaRegistro(r + 1),
    ArrowUp: () => irParaRegistro(r - 1),
    PageDown: () => irParaRegistro(r + pagina),
    PageUp: () => irParaRegistro(r - pagina),
    Home: () => irParaRegistro(0),
    End: () => irParaRegistro(registros - 1),
    Enter: () => trocarModo("arvore"),
  };
  const acao = acoes[e.key];
  if (!acao) return;
  e.preventDefault();
  try {
    await acao();
  } catch (erro) {
    status.textContent = `${t.erro}: ${erro}`;
  }
}

// ---- Estrutura: o que o núcleo inferiu, um caminho por linha. ----

/** Pede a estrutura se a inferência já acabou; senão o evento `varredura` (inferiu) chama de novo. */
async function carregarEstrutura(): Promise<void> {
  if (estr || !resumo?.inferiu) return desenharEstrutura();
  const g = resumo.geracao;
  const d = docAtivo();
  const e = await chamar<Estrutura | null>("estrutura");
  if (!e || d !== docAtivo() || g !== resumo?.geracao) return; // trocou de aba ou reabriu
  estr = itensEstrutura(e, t, fmt);
  selE = 0;
  registrosE = e.registros;
  desenharEstrutura();
}

// shortcut: sem rolagem virtual (são centenas de caminhos, não linhas do arquivo); virtualizar
// como a Árvore se aparecer arquivo com dezenas de milhares de caminhos.
function desenharEstrutura(): void {
  const resumoEl = $("estrutura-resumo");
  if (!estr) {
    resumoEl.textContent = t.estrutura.inferindo;
    estruturaLinhas.innerHTML = "";
  } else {
    resumoEl.textContent = registrosE ? t.estrutura.resumo(fmt(estr.length), fmt(registrosE)) : t.vazio;
    estruturaLinhas.innerHTML = registrosE
      ? estr.map((it, i) => `<div class="row" id="e${i}" data-i="${i}" role="option" aria-selected="${i === selE}" aria-label="${esc(it.rotulo)}">${it.html}</div>`).join("")
      : "";
  }
  const el = document.getElementById(`e${selE}`);
  if (el) {
    estruturaEl.setAttribute("aria-activedescendant", el.id);
    el.scrollIntoView({ block: "nearest" });
  } else estruturaEl.removeAttribute("aria-activedescendant");
  pedirPerfil();
  rodape();
}

/** Estatísticas do caminho selecionado, pedidas depois de uma pausa (o núcleo varre o arquivo). */
function pedirPerfil(): void {
  const it = estr?.[selE];
  const indice = it?.indice ?? null;
  perfilEl.hidden = modo !== "estrutura" || indice === null || !registrosE;
  const de = `${docAtivo()}:${resumo?.geracao}:${indice}`;
  if (perfilEl.hidden || de === perfilDe) return;
  perfilDe = de;
  clearTimeout(esperaPerfil);
  perfilEl.innerHTML = `<p class="pm">${esc(t.estrutura.calculando)}</p>`;
  perfilAtual = null;
  esperaPerfil = window.setTimeout(() => {
    chamar<Perfil | null>("perfil", { indice })
      .then((p) => {
        if (p && de === perfilDe) {
          perfilAtual = p;
          perfilEl.innerHTML = detalheE(it!.caminho, p, t, fmt);
        }
      })
      .catch((erro) => de === perfilDe && (status.textContent = `${t.erro}: ${erro}`));
  }, 200);
}

function moverE(i: number): void {
  if (!estr?.length) return;
  selE = Math.max(0, Math.min(estr.length - 1, i));
  desenharEstrutura();
}

/** Primeira ocorrência na Árvore: o registro dela (o núcleo dá a linha, não o nó). */
async function abrirOcorrencia(): Promise<void> {
  const linha = estr?.[selE]?.linha;
  if (linha === null || linha === undefined) return;
  await focarRegistro(linha);
}

/** Filtra os registros pelo `alvo` e mostra na Tabela (ou na Árvore, se não houver Tabela, para
 * ⌘↓/⌘↑ andar entre eles). Corre em 2º plano: o fim chega pelo evento `filtragem`. */
async function filtrarRegistros(alvo: Alvo, rotulo: string): Promise<void> {
  trocarModo(grade.disponivel() ? "tabela" : "arvore");
  if (modo !== "tabela") status.textContent = t.tabela.filtro.filtrando(rotulo, "0");
  const msg = await grade.filtrar(alvo, rotulo);
  if (msg) status.textContent = msg;
}

function filtrarItem(): Promise<void> | undefined {
  const it = estr?.[selE];
  if (!it || !registrosE) return;
  return filtrarRegistros(it.alvo, rotuloFiltro({ caminho: it.caminho, tem: it.valor === null ? true : null, valor: it.valor }, t));
}

/** ⌘↓/⌘↑ na Árvore: o registro filtrado seguinte (ou anterior). */
async function andarNoFiltro(passo: 1 | -1): Promise<void> {
  const v = grade.vizinho(passo);
  if (!v) return void (status.textContent = t.tabela.filtro.semFiltro);
  const f = await chamar<{ posicao: number; total: number; linha: number; byte: number } | null>("filtrado", { posicao: v.posicao });
  if (!f) return;
  await revelar(f.linha, f.byte);
  status.textContent = t.tabela.filtro.navegar(fmt(f.posicao + 1), fmt(f.total));
}

function teclaEstrutura(e: KeyboardEvent): void {
  const pagina = Math.max(1, Math.floor(estruturaEl.clientHeight / ALTURA) - 2);
  const acoes: Record<string, () => unknown> = {
    ArrowDown: () => moverE(selE + 1),
    ArrowUp: () => moverE(selE - 1),
    PageDown: () => moverE(selE + pagina),
    PageUp: () => moverE(selE - pagina),
    Home: () => moverE(0),
    End: () => moverE(Infinity),
    Enter: () => abrirOcorrencia(),
    f: () => filtrarItem(),
  };
  const acao = acoes[e.key];
  if (!acao || (e.key === "f" && (e.metaKey || e.ctrlKey || e.altKey))) return; // ⌘F é a busca
  e.preventDefault();
  Promise.resolve(acao()).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
}

/** Foca `el`, a menos que o usuário esteja andando pela barra de abas (aba ainda preparando não rouba o foco)
 *  ou digitando a consulta enquanto o resultado dela abre (ao vivo). */
function focar(el: HTMLElement | null | undefined): void {
  const foco = document.activeElement;
  if ($("arquivos-lista").contains(foco) || (abaAtiva()?.quieta && $("consulta").contains(foco))) return;
  el?.focus();
}

/** Marca `atual` num grupo de abas: só ela entra na ordem do Tab. */
function marcarAba(grupo: Record<string, HTMLElement>, atual: string): void {
  for (const [k, aba] of Object.entries(grupo)) {
    aba.setAttribute("aria-selected", String(k === atual));
    aba.tabIndex = k === atual ? 0 : -1;
  }
}

/** Abre a área na última vista usada nela; na primeira vez, em Registros, na sugerida. */
function trocarArea(area: Area): void {
  const a = abaAtiva();
  if (!a || area === areaDe(modo)) return;
  const inedita = !a.ultimas[area];
  trocarModo(vistaDa(area, a.ultimas, sugerido()));
  // A sugestão ainda é palpite: `mudou` confere quando a montagem da Tabela responder.
  if (inedita && area === "registros" && grade.disponivel() === null) palpite = true;
}

/** `rolagem`: [árvore, texto] guardados na aba; sem ela, a seleção vem para a vista. */
function trocarModo(m: Modo, rolagem?: [number, number]): void {
  if (m !== "exportar") exportar.parar();
  if (m !== "diff") diff.parar();
  if (m !== "resumo") relatorio.esconder();
  modo = m;
  palpite = false;
  $("busca").hidden = semBusca();
  mostrarFiltro();
  const area = areaDe(m);
  const a = abaAtiva();
  if (a) a.ultimas[area] = m;
  marcarAba(areas, area);
  marcarAba(vistas, m);
  $("vistas").hidden = AREAS[area].length < 2;
  for (const k of ["relatorio", "registros"] as const) $(`vistas-${k}`).hidden = k !== area;
  arvore.hidden = m !== "arvore";
  textoEl.hidden = m !== "texto";
  estruturaEl.hidden = m !== "estrutura";
  perfilEl.hidden = true; // Estrutura mostra de novo em `pedirPerfil`
  perfilDe = "";
  $("tabela-vista").hidden = m !== "tabela";
  relatorioEl.hidden = m !== "resumo";
  mostrarInspetor();
  exportarEl.hidden = m !== "exportar";
  diffEl.hidden = m !== "diff";
  if (m === "tabela") {
    grade.mostrar();
    rodape();
    focar(tabelaEl);
  } else if (m === "resumo") {
    rodape();
    if (a && resumo) relatorio.mostrar(a, resumo.geracao, resumo.inferiu);
    desenharLeitura();
    focar(visaoAtual());
  } else if (m === "exportar") {
    rodape();
    void exportar.mostrar();
    focar(exportarEl);
  } else if (m === "diff") {
    rodape();
    diff.mostrar();
    focar(diffEl);
  } else if (m === "estrutura") {
    void carregarEstrutura().catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
    focar(estruturaEl);
  } else if (m === "texto") {
    alvo = atual?.registro ?? 0;
    if (rolagem) {
      textoAlto.style.height = espaco(textoEl, registros, ALTURA_TEXTO);
      textoEl.scrollTop = rolagem[1];
    } else mostrarEm(textoEl, alvo, registros, ALTURA_TEXTO);
    desenharTexto();
    focar(textoEl);
  } else {
    if (rolagem) {
      alto.style.height = espaco(arvore, total, ALTURA);
      arvore.scrollTop = rolagem[0];
    }
    void recarregar().then(() => {
      if (!rolagem) mostrarLinha(sel);
      desenhar();
    });
    focar(arvore);
  }
}

/** Recarrega a janela atual depois de uma mudança na lista, sem piscar linhas vazias. */
async function recarregar(): Promise<void> {
  versao++;
  pedido = null;
  const { primeira, cabem } = geometria();
  const v = versao;
  const inicio = Math.max(0, primeira - Math.floor((BLOCO - cabem) / 2));
  const linhas = await chamar<Linha[]>("linhas", { inicio, quantidade: BLOCO });
  if (v !== versao) return;
  cache = { inicio, linhas };
  desenhar();
}

async function alternar(v: number): Promise<void> {
  total = await chamar<number>("alternar", { v });
  await recarregar();
}

async function aoTeclado(e: KeyboardEvent): Promise<void> {
  if ((e.metaKey || e.ctrlKey) && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    return andarNoFiltro(e.key === "ArrowDown" ? 1 : -1).catch((erro) => void (status.textContent = `${t.erro}: ${erro}`));
  }
  const l = linhaEm(sel);
  const pagina = Math.max(1, geometria().cabem - 2);
  const acoes: Record<string, () => unknown> = {
    ArrowDown: () => mover(sel + 1),
    ArrowUp: () => mover(sel - 1),
    PageDown: () => mover(sel + pagina),
    PageUp: () => mover(sel - pagina),
    Home: () => mover(0),
    End: () => mover(total - 1),
    Enter: () => l?.expansivel && alternar(sel),
    ArrowRight: () => (l?.aberto ? mover(sel + 1) : l?.expansivel && alternar(sel)),
    ArrowLeft: async () => {
      if (l?.aberto) return alternar(sel);
      const p = await chamar<number | null>("pai", { v: sel });
      if (p !== null) mover(p);
    },
  };
  const acao = acoes[e.key];
  if (!acao) return;
  e.preventDefault();
  try {
    await acao();
  } catch (erro) {
    status.textContent = `${t.erro}: ${erro}`;
  }
}

async function abrirFormatado(registro = atual?.registro): Promise<void> {
  if (registro === undefined) return;
  const dialogo = $<HTMLDialogElement>("formatado");
  $("formatado-titulo").textContent = `${t.registroFormatado} · ${t.linha(fmt(noArquivo(registro)))}`;
  try {
    const f = await chamar<{ texto: string; truncado: boolean; teto: number }>("formatado", { registro });
    $("formatado-texto").innerHTML = visivel(f.texto);
    if (f.truncado) $("formatado-titulo").textContent += ` · ${t.formatadoTruncado(fmt(f.teto / 2 ** 20))}`;
    dialogo.showModal();
  } catch (erro) {
    status.textContent = `${t.erro}: ${erro}`;
  }
}

let antesDaCopia: { msg: string; texto: string } | null = null;
/** Copia o nó `v` (chamar dentro do clique ou da tecla) e confirma no status e no botão. */
function copiarComo(v: number, f: Formato, botao?: HTMLElement): void {
  confirmarCopia(copiarNo(v, f), f, botao);
}
/** Confirma no status e no botão a cópia de `p` (texto copiado, no formato `f`). */
function confirmarCopia(p: Promise<string>, f: Formato, botao?: HTMLElement): void {
  p.then(
    (s) => {
      const msg = t.copiar.feito(t.copiar[f], resumir(s));
      // Volta o status de antes, se nada mais o trocou nesse meio-tempo.
      antesDaCopia = { msg, texto: antesDaCopia?.texto ?? status.textContent ?? "" };
      status.textContent = msg;
      setTimeout(() => {
        if (antesDaCopia?.msg !== msg) return;
        if (status.textContent === msg) status.textContent = antesDaCopia.texto;
        antesDaCopia = null;
      }, 2500);
      if (!botao) return;
      const antes = botao.innerHTML;
      botao.innerHTML = botao === copiar ? `${icone("check")}<span>${t.copiado}</span>` : icone("check");
      setTimeout(() => (botao.innerHTML = antes), 1500);
    },
    (erro) => (status.textContent = `${t.erro}: ${erro}`),
  );
}

const resultado = criarResultado($("painel-resultado"), {
  fmt,
  linha: (r) => noArquivo(r),
  proximo: () => {
    if (modo === "tabela") grade.descer();
    else if (atual) void passarPara(atual.registro + 1);
  },
  inteiro: (r) => void abrirFormatado(r),
  erro: (e) => `${t.erro}: ${e}`,
});
/** Com um filtro aberto, o inspetor é do registro escolhido. */
function mostrarResultado(): void {
  mostrarInspetor();
  regua.semJanela(!!origem() && !registros);
  const g = modo === "tabela" ? grade.registro() : null;
  const naLista = modo === "arvore" || modo === "texto";
  const r = !origem() ? null : g ? g.registro : naLista && atual ? atual.registro : null;
  resultado.mostrar(r, registros, versao, g ? g.tem : r !== null && r + 1 < registros);
}
/** O registro `r` na Árvore ou no Texto, sem tirar o foco do botão. */
async function passarPara(r: number): Promise<void> {
  const v = await chamar<number | null>("ir_para", { registro: r });
  if (v === null) return;
  if (modo === "texto") await selecionar(v);
  else mover(v);
}
const menu = criarMenu($("menu"), (f) => copiarComo(sel, f));

const consulta = criarConsulta($("busca") as HTMLFormElement, $("consulta"), {
  aberto: () => abaAtiva()?.caminho ?? null,
  // Resultado e volta abrem na visão em uso, sem passar pelo painel de entrada.
  abrir: async (c, id) => {
    const a = lista.find((x) => x.doc === id);
    if (!a) return;
    a.quieta = true; // `preparar` desliga ao terminar
    await mostrar(c, a, a === abaAtiva() ? modo : a.modo);
  },
  voltar: () => visaoAtual().focus(),
  mudou: () => {
    campo.atualizar();
    mostrarFiltro();
  },
  editar: () => abrirCampo("jq"),
  fmt,
});

const salvarComo = criarSalvarComo($<HTMLDialogElement>("salvar-como"), { fmt, avisar: (m) => (status.textContent = m) });
/** Abre o "Salvar como…" da aba ativa; com resultado de consulta aberto, a fonte é o original. */
function abrirSalvarComo(): void {
  const a = abaAtiva();
  if (!a?.doc || !a.caminho) return;
  const { original, jq } = consulta.fonte();
  salvarComo.abrir({
    id: a.doc,
    caminho: original ?? a.caminho,
    nome: (original ?? a.arquivo ?? a.caminho).split(/[\\/]/).pop()!,
    jq,
    filtro: original ? null : grade.alvo(),
  });
}
$("salvar-como-abrir").textContent = t.salvarComo.abrir;
$("salvar-como-abrir").addEventListener("click", abrirSalvarComo);

// ---- Abas de arquivo ----

/** Uma aba. Os campos de estado só valem fora da aba ativa: a ativa vive nas variáveis do módulo. */
interface Aba {
  chave: number; // id no DOM
  doc: number | null; // documento no Rust (null: aba vazia ou abrindo)
  arquivo: string | null; // arquivo do usuário (dá o nome da aba)
  rotulo?: string; // nome da aba no lugar do do arquivo (baixado de URL: o arquivo é do cache)
  caminho: string | null; // o aberto agora: o arquivo ou o resultado de uma consulta
  ms: string; // tempo de abertura, para o painel
  ultimas: Ultimas; // última vista de cada área: voltar à área volta a ela
  visao?: Modo; // visão pedida ao abrir; vale quando a aba for preparada
  total: number;
  registros: number;
  sel: number;
  modo: Modo;
  resumo: Resumo | null; // null: aberta no Rust, mas ainda não preparada na tela
  origem?: Origem | null; // resultado de consulta aberto: de que linha veio cada um
  quieta?: boolean; // abrindo resultado de consulta: até preparar, não tira o foco do campo da consulta
  atual: Linha | undefined;
  alvo: number;
  rolagem: [number, number];
  status: string;
  estr: ItemE[] | null; // Estrutura já formatada (null: ainda não pedida)
  selE: number;
  registrosE: number;
  seguindo: boolean; // modo seguir ligado: o arquivo é relido a cada SEGUIR_MS
  novas: number; // registros que chegaram e o usuário ainda não viu
}
const listaEl = $("arquivos-lista");
const semArquivo = $("sem-arquivo");
const area = $("area");
const soltar = $("soltar");
let chaves = 0;
let lista: Aba[] = [];
let ativa = -1;
const abaAtiva = (): Aba | undefined => lista[ativa];
const abaVazia = (): Aba => ({
  chave: ++chaves, doc: null, arquivo: null, caminho: null, ms: "", total: 0, registros: 0, sel: 0, modo: "arvore", ultimas: {},
  resumo: null, atual: undefined, alvo: 0, rolagem: [0, 0], status: "",
  estr: null, selE: 0, registrosE: 0, seguindo: false, novas: 0,
});
/** Acima desta soma de registros nas abas, abrir mais um avisa (o Rust guarda índice e árvore de cada). */
const AVISO_REGISTROS = 50_000_000;

function guardar(a: Aba): void {
  Object.assign(a, {
    total, registros, sel, modo, resumo, atual, alvo, estr, selE, registrosE,
    rolagem: [arvore.scrollTop, textoEl.scrollTop], status: status.textContent ?? "",
  });
}

function nomesDasAbas(): string[] {
  const base = nomes(lista.map((a) => a.arquivo), t.abasArquivos.vazia);
  return lista.map((a, i) => (a.arquivo && (a.rotulo ?? nomeExemplo(a.arquivo))) || base[i]);
}

function desenharAbas(): void {
  const n = nomesDasAbas();
  listaEl.innerHTML = lista
    .map((a, i) => {
      const s = i === ativa;
      const atalho = i < 8 ? ` aria-keyshortcuts="Meta+${i + 1} Control+${i + 1}"` : "";
      // Só a ativa aponta para o painel: no WebKit, aba cujo painel tem o foco conta como selecionada.
      const painel = s ? ` aria-controls="${a.doc === null ? "sem-arquivo" : "area"}"` : "";
      return `<div class="arq" role="presentation"><button role="tab" type="button" id="arq-${a.chave}" data-i="${i}"
        aria-selected="${s}"${painel} tabindex="${s ? 0 : -1}"
        title="${esc(a.arquivo ?? n[i])}"${atalho}>${esc(n[i])}</button><button class="ib" type="button" tabindex="-1"
        data-fechar="${i}" aria-label="${esc(t.abasArquivos.fechar(n[i]))}">${icone("x")}</button></div>`;
    })
    .join("");
  $("arquivos").hidden = lista.length < 2;
  const a = abaAtiva();
  if (!a) return;
  area.setAttribute("aria-labelledby", `arq-${a.chave}`);
  semArquivo.setAttribute("aria-labelledby", `arq-${a.chave}`);
  $("nome").textContent = a.arquivo ? semInvisiveis(n[ativa]) : "";
  document.getElementById(`arq-${a.chave}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Mostra a aba `i`: guarda a que sai e traz o estado da que entra. `foco`: o foco fica na aba. */
function ativar(i: number, foco = false): void {
  const antes = abaAtiva();
  if (antes && i !== ativa) {
    exportar.parar(); // validação é do doc que sai
    guardar(antes);
  }
  ativa = i;
  const a = lista[i];
  ({ total, registros, sel, modo, resumo, atual, alvo, estr, selE, registrosE } = a);
  status.textContent = a.status;
  mostrarCancelar();
  mostrarSeguir();
  // Respostas em voo eram da aba que saiu.
  versao++;
  selecao++;
  irN++;
  cache = texto = null;
  pedido = pedidoTexto = null;
  usarDoc(a.doc);
  busca.usar(a.doc);
  consulta.usar(a.doc);
  campo.usar(a.doc);
  desenharAbas();
  const vazia = a.doc === null;
  semArquivo.hidden = !vazia;
  area.hidden = vazia;
  for (const id of ["areas", "busca", "inspetor", "ver-formatado", "copiar"]) $(id).hidden = vazia; // sem arquivo não há o que ver nem buscar
  faixa.textContent = "";
  desenharInspetor(); // sem resumo ainda: limpa o da aba que saiu
  mostrarFiltro();
  if (vazia) {
    regua.abrir(0, "vazio");
    migalhasDe = "";
    migalhar([]); // o rodapé não guarda o nome do arquivo fechado
  }
  else if (!resumo) preparando = preparar(a, a.visao);
  else {
    prepararRegua();
    trocarModo(modo, a.rolagem);
  }
  if (foco) document.getElementById(`arq-${a.chave}`)?.focus();
  else if (vazia && !a.arquivo) $("sem-arquivo-abrir").focus();
}

/** De que linhas do arquivo veio o resultado de filtro aberto (`null`: a aba mostra o arquivo). */
const origem = (): Origem | null => abaAtiva()?.origem ?? null;
/** Registro da lista → número da linha no arquivo do usuário. */
const noArquivo = (r: number) => (origem()?.linhas[r] ?? r) + 1;

/** Régua do documento ativo, com a contagem e as cores que a varredura já trouxe. */
function prepararRegua(): void {
  if (!resumo) return;
  const deRegistros = ["objetos", "valores", "misto"].includes(resumo.conteudo);
  regua.abrir(registros, deRegistros || origem() ? "registros" : resumo.conteudo === "vazio" ? "vazio" : "partes", origem());
  regua.andamento(resumo);
  regua.busca(busca.ativa());
}

/** Abas abrindo agora, com o id da abertura: a descompactação delas tem progresso e cancelamento.
 * Id e não caminho: o mesmo arquivo pode estar abrindo em duas abas. */
const abrindo = new Map<Aba, number>();
const cancelarAbertura = $<HTMLButtonElement>("cancelar-abertura");
const mostrarCancelar = () => void (cancelarAbertura.hidden = !abrindo.has(abaAtiva()!));
const cancelarDe = (a: Aba) => {
  const abertura = abrindo.get(a);
  if (abertura) void chamar("cancelar_abertura", { abertura }).catch(() => {});
};
cancelarAbertura.textContent = t.compactado.cancelar;
cancelarAbertura.addEventListener("click", () => cancelarDe(abaAtiva()!));
void listen<{ abertura: number; lidos: number; total: number }>("descompactando", ({ payload: p }) => {
  for (const [a, abertura] of abrindo) {
    if (abertura !== p.abertura) continue;
    a.status = t.descompactando(Math.floor((p.lidos * 100) / Math.max(p.total, 1)));
    if (a === abaAtiva()) status.textContent = a.status;
  }
});

// ---- Modo seguir: arquivo que cresce (como `tail -f`). O Rust lê só o que chegou (`nucleo::vivo`). ----

const SEGUIR_MS = 1000;
const seguirBtn = $<HTMLButtonElement>("seguir");
const novasBtn = $<HTMLButtonElement>("novas");
/** Abas com leitura em voo: um intervalo lento não empilha chamadas. */
const lendo = new Set<Aba>();
/** Preparo em curso da aba ativa (o modo seguir rola até o fim depois dele). */
let preparando: Promise<void> = Promise.resolve();
seguirBtn.title = t.seguir.dica;
novasBtn.title = t.seguir.irAoFim;

/** Seguir vale para o arquivo do usuário aberto como está (não exemplo nem resultado de consulta). */
const podeSeguir = (a: Aba) => a.doc !== null && !!a.arquivo && a.caminho === a.arquivo && !nomeExemplo(a.arquivo);

function mostrarSeguir(): void {
  const a = abaAtiva();
  seguirBtn.hidden = !a || !podeSeguir(a);
  novasBtn.hidden = seguirBtn.hidden || !a?.novas;
  if (!a) return;
  seguirBtn.setAttribute("aria-pressed", String(a.seguindo));
  seguirBtn.textContent = a.seguindo ? t.seguir.pausar : t.seguir.seguir;
  novasBtn.textContent = t.seguir.novas(fmt(a.novas));
}

/** Elemento que rola no modo atual (sem rolagem própria: Painel, Estrutura, Exportar). */
const rolavel = (): HTMLElement | null =>
  modo === "arvore" ? arvore : modo === "texto" ? textoEl : modo === "tabela" ? tabelaEl : null;
const noFim = (): boolean => {
  const el = rolavel();
  return !!el && el.scrollTop + el.clientHeight >= el.scrollHeight - 2 * ALTURA;
};
const irAoFim = () => void rolavel()?.scrollTo({ top: rolavel()!.scrollHeight });

async function lerSeguido(a: Aba): Promise<void> {
  lendo.add(a);
  try {
    const r = await invoke<{ total: number; registros: number; novas: number; reescrito: boolean }>("seguir", {
      caminho: a.arquivo,
      id: a.doc,
    });
    // Pausada no meio: o Rust já instalou a leitura, então a aba a aplica do mesmo jeito.
    if (!lista.includes(a)) return; // fechada no meio
    const ativaAgora = a === abaAtiva();
    const fim = ativaAgora && noFim();
    if (fim) a.novas = 0;
    if (r.novas || r.reescrito) {
      if (ativaAgora) guardar(a);
      a.novas = naoVistas(a.novas, r, fim);
      Object.assign(a, {
        total: r.total, registros: r.registros, resumo: null, estr: null, visao: a.modo,
        status: r.reescrito ? t.seguir.reescrito : t.seguir.seguindo(plural(r.registros, t.registros)),
      });
      if (r.reescrito) Object.assign(a, { sel: 0, atual: undefined, alvo: 0, rolagem: [0, 0] });
      if (ativaAgora) {
        ativar(ativa);
        await preparando;
        if (fim && a === abaAtiva()) irAoFim();
      }
    }
    if (a === abaAtiva()) mostrarSeguir();
  } catch (erro) {
    // Sem o arquivo (no meio de uma rotação, apagado) ou compactado: pausa e diz por quê.
    if (!lista.includes(a)) return;
    a.seguindo = false;
    a.status = `${t.erro}: ${erroDoRust(String(erro))}`;
    if (a === abaAtiva()) {
      status.textContent = a.status;
      mostrarSeguir();
    }
  } finally {
    lendo.delete(a);
  }
}

setInterval(() => {
  for (const a of lista) if (a.seguindo && !lendo.has(a)) void lerSeguido(a);
}, SEGUIR_MS);

seguirBtn.addEventListener("click", () => {
  const a = abaAtiva();
  if (!a || !podeSeguir(a)) return;
  // Pausar só para de chamar: a cópia fica no Rust e, ao retomar, confere o original contra a
  // última leitura (trocado no meio da pausa: reabre).
  a.seguindo = !a.seguindo;
  if (a.seguindo && !lendo.has(a)) void lerSeguido(a);
  mostrarSeguir();
});
novasBtn.addEventListener("click", () => {
  const a = abaAtiva();
  if (!a) return;
  a.novas = 0;
  irAoFim();
  mostrarSeguir();
});

/** Erro do `abrir` no idioma da interface (os da descompactação vêm como código do Rust). */
function erroAoAbrir(erro: unknown): string {
  const e = String(erro);
  return e === "jasao:cancelada" ? t.compactado.cancelada : `${t.erro}: ${erroDoRust(e)}`;
}

/** Abre `caminho` no documento da aba `a` (cria o documento se a aba ainda não tiver); diz se abriu.
 * `forcar`: abre compactado acima da razão de bomba (o usuário confirmou). */
async function mostrar(caminho: string, a: Aba, visao?: Modo, forcar = false): Promise<boolean> {
  if (a.doc !== null) consulta.abriu(caminho, a.doc);
  a.status = t.abrindo;
  if (a === abaAtiva()) status.textContent = t.abrindo;
  try {
    // O id vem do backend já registrado: o Cancelar antes de o `abrir` começar não se perde.
    const abertura = await chamar<number>("nova_abertura");
    abrindo.set(a, abertura);
    mostrarCancelar();
    const inicio = performance.now();
    const r = await chamar<{ id: number; total: number }>("abrir", { caminho, id: a.doc, abertura, forcar }).finally(
      () => {
        if (abrindo.get(a) === abertura) abrindo.delete(a);
        mostrarCancelar();
      },
    );
    if (!lista.includes(a)) {
      void chamar("fechar", { id: r.id }).catch(() => {}); // aba fechada no meio
      return false;
    }
    const ms = fmt(Math.round(performance.now() - inicio));
    Object.assign(a, {
      doc: r.id, caminho, ms, visao, total: r.total, registros: r.total, sel: 0, atual: undefined, alvo: 0,
      resumo: null, rolagem: [0, 0], status: "", estr: null, selE: 0,
      seguindo: false, novas: 0, // `abrir` no Rust sai do modo seguir
    });
    const soma = lista.reduce((n, x) => n + x.registros, 0);
    if (soma > AVISO_REGISTROS) a.status = t.abasArquivos.memoria(fmt(soma));
    if (a === abaAtiva()) ativar(ativa);
    else desenharAbas();
    return true;
  } catch (erro) {
    if (!lista.includes(a)) return false; // aba fechada no meio (fechar cancela a descompactação)
    if (
      String(erro) === "jasao:razao" &&
      (await ask(t.compactado.razao, { title: t.compactado.titulo, kind: "warning" })) &&
      lista.includes(a)
    )
      return mostrar(caminho, a, visao, true);
    const msg = erroAoAbrir(erro);
    if (a.doc === null) {
      // Não abriu: a aba sai em vez de ficar quebrada; o erro aparece na aba que ficar ativa.
      const i = lista.indexOf(a);
      if (i >= 0) fecharAba(i);
      abaAtiva()!.status = status.textContent = msg;
    } else {
      a.status = msg;
      if (a === abaAtiva()) status.textContent = msg;
    }
    return false;
  }
}

/** O relatório do resultado saiu: o cabeçalho diz o que os resultados têm em comum. */
async function resumirResultado(a: Aba): Promise<void> {
  if (a.doc === null || a.caminho === a.arquivo) return;
  const caminho = a.caminho;
  const r = await chamar<Relatorio | null>("relatorio", { id: a.doc }).catch(() => null);
  if (r && a.doc !== null && a.caminho === caminho) consulta.resumir(a.doc, r);
}

/** Primeira vez na tela de um documento já aberto no Rust: resumo, régua e visão inicial. */
async function preparar(a: Aba, visao?: Modo): Promise<void> {
  const v = versao;
  try {
    const [r, de] = await Promise.all([chamar<Resumo>("resumo"), chamar<ArrayBuffer>("origem")]);
    if (v !== versao) return; // trocou de aba: prepara quando voltar
    a.origem = lerOrigem(de);
    consulta.veio(a.doc!, a.origem);
    if (r.inferiu) void resumirResultado(a);
    resumo = r;
    prepararRegua();
    desenharInspetor();
    const destino = visao ?? destinoAoAbrir();
    await recarregar(); // incrementa `versao`: daqui em diante, trocar de aba é o que cancela
    if (destino === "texto") await selecionar(0);
    if (abaAtiva() !== a) return;
    trocarModo(destino);
    // "Sugerido" escolheu antes de saber se a Tabela serve; se já se sabe, confere agora, senão `mudou` confere.
    // Resultado de filtro que não cabe em tabela (valores soltos, ou nada) também vai à Árvore.
    if (visao ? visao === "tabela" && !!origem() : lerPreferencia() === "sugerido") {
      if (grade.disponivel() === null) palpite = true;
      else if (sugerido() !== destino) trocarModo(sugerido());
    }
    grade.inferiu(); // já montada: confere o palpite agora
    busca.reabrir();
    a.quieta = false;
  } catch (erro) {
    a.quieta = false;
    if (v === versao) status.textContent = `${t.erro}: ${erro}`;
  }
}

/** Abre o arquivo numa aba: a dele, se já estiver aberto; a ativa, se vazia; senão uma nova. */
async function abrirEmAba(caminho: string, rotulo?: string): Promise<boolean> {
  const j = lista.findIndex((a) => a.arquivo === caminho);
  if (j >= 0) {
    ativar(j);
    return true;
  }
  if (abaAtiva()?.arquivo !== null) novaAba();
  const a = abaAtiva()!;
  a.arquivo = caminho;
  a.rotulo = rotulo;
  desenharAbas();
  return mostrar(caminho, a);
}

/** Recente ou pedido do sistema: se não abriu porque o arquivo sumiu, sai dos recentes com aviso. */
async function abrirPedido(caminho: string): Promise<void> {
  if (await abrirEmAba(caminho)) return;
  if (await invoke<boolean>("recente_ausente", { caminho })) {
    status.textContent = t.recentes.sumiu(caminho.split(/[\\/]/).pop() ?? caminho);
  }
}

function novaAba(): void {
  const i = posicaoNova(lista.length, ativa);
  lista.splice(i, 0, abaVazia());
  if (i <= ativa) ativa++;
  ativar(i);
}

/** Fecha a aba `i` e libera o documento dela; fechar a última deixa uma aba vazia. */
function fecharAba(i: number): void {
  const a = lista[i];
  if (!a) return;
  cancelarDe(a);
  if (a.doc !== null) {
    void chamar("fechar", { id: a.doc }).catch(() => {}); // já fechado: nada a liberar
    busca.fechar(a.doc);
    campo.fechar(a.doc);
    consulta.fechar(a.doc);
    grade.esquecer(a.doc);
  }
  const eraAtiva = i === ativa;
  const nova = aposFechar(lista.length, i, ativa);
  lista.splice(i, 1);
  if (!lista.length) lista.push(abaVazia());
  diff.abasMudaram(); // o diff de valores com o doc fechado para
  if (eraAtiva || nova < 0) {
    ativa = -1;
    ativar(Math.max(0, nova));
  } else {
    ativa = nova;
    desenharAbas();
  }
}

listaEl.addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  const f = alvo.closest<HTMLElement>("[data-fechar]");
  if (f) return fecharAba(Number(f.dataset.fechar));
  const tab = alvo.closest<HTMLElement>("[data-i]");
  if (tab) ativar(Number(tab.dataset.i), true);
});
listaEl.addEventListener("auxclick", (e) => {
  const tab = (e.target as HTMLElement).closest(".arq")?.querySelector<HTMLElement>("[data-i]");
  if (e.button === 1 && tab) fecharAba(Number(tab.dataset.i));
});
listaEl.addEventListener("keydown", (e) => {
  const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
  if (!tab) return;
  const i = Number(tab.dataset.i);
  const n = lista.length;
  const destino =
    e.key === "ArrowRight" ? ciclo(n, i, 1)
    : e.key === "ArrowLeft" ? ciclo(n, i, -1)
    : e.key === "Home" ? 0
    : e.key === "End" ? n - 1
    : null;
  if (destino !== null) {
    e.preventDefault();
    ativar(destino, true);
  } else if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    fecharAba(i);
    document.getElementById(`arq-${abaAtiva()!.chave}`)?.focus();
  }
});
$("nova-aba").addEventListener("click", novaAba);

// ---- Inspetor (laudo), título, rodapé e a visão sugerida ao abrir. ----

type Conteudo = keyof typeof t.painel.conteudo;
interface Andamento {
  geracao: number; varridas: number; total: number; invalidas: number; vazias: number; fim: boolean;
  campos: number | null; legenda: Legenda | null; coloriu: boolean; partes: Partes | null; inferiu: boolean; tabelou: boolean;
  /** Registros pela inferência (o número da Estrutura e do laudo); `null` até ela acabar. */
  registros: number | null;
}
interface Resumo extends Andamento { conteudo: Conteudo; bytes: number; linhas: number }

/** Visão sugerida: a Tabela, se o arquivo vira colunas; senão a Árvore. Com a Tabela ainda
 * indefinida, o tipo do conteúdo decide (e `mudou` confere quando a montagem responde). */
const sugerido = (): Modo => ((grade.disponivel() ?? resumo?.conteudo === "objetos") ? "tabela" : "arvore");
const PREFERENCIA = "jasao.aoAbrir";
/** Sem escolha (ou com "painel", o antigo padrão): abre no Resumo. */
const opcoes = Object.keys(t.painel.pref) as (keyof typeof t.painel.pref)[];
const painel = $("painel");
const inspetorBtn = $("inspetor");
const preferencia = $<HTMLSelectElement>("painel-pref");
let resumo: Resumo | null = null;
/** Laudo do documento e geração em `laudoDe` (`null`: inferência em curso). */
let laudo: Laudo | null = null;
let laudoDe = "";
/** O "sugerido" escolheu o modo antes de a montagem dizer se a Tabela serve. */
let palpite = false;

function lerPreferencia(): string {
  let v: string | null = null;
  try {
    v = localStorage.getItem(PREFERENCIA);
  } catch {} // armazenamento bloqueado: fica o padrão
  return v !== null && (opcoes as string[]).includes(v) ? v : "resumo";
}

function destinoAoAbrir(): Modo {
  const p = lerPreferencia();
  return p === "sugerido" ? sugerido() : (p as Modo);
}


/** Até onde foi a leitura, na tela do relatório ainda sem relatório. */
const desenharLeitura = () =>
  void (resumo && relatorio.andamento(resumo.fim ? "" : t.painel.analisando(fmt(resumo.varridas), fmt(resumo.total))));

/** Números do arquivo no título, no inspetor e no rodapé: refeitos a cada aviso de progresso da varredura. */
function desenharAndamento(): void {
  const a = abaAtiva();
  const ids = ["meta", "meta-st", "aberto-ms", "painel-meta"];
  if (!resumo || !a) {
    for (const id of ids) $(id).textContent = "";
    return;
  }
  const n = contagemArquivo(resumo.registros, resumo.linhas, fmt);
  $("meta").textContent = $("meta-st").textContent = `${origem() ? t.consulta.filtrado(fmt(registros), fmt(origem()!.total)) : `${t.painel.conteudo[resumo.conteudo]} · ${n}`} · ${tamanho(resumo.bytes)}`;
  $("aberto-ms").textContent = a.ms ? t.barra.abertoEm(a.ms) : "";
  $("painel-meta").innerHTML =
    `${tamanho(resumo.bytes)} · ${n}` +
    (resumo.campos || resumo.invalidas || resumo.vazias ? "<br>" : "") +
    [resumo.campos ? plural(resumo.campos, t.campos) : "",
      resumo.invalidas ? `<span class="bad">${t.laudo.invalidas(fmt(resumo.invalidas), null)}</span>` : "",
      resumo.vazias ? t.laudo.vazias(fmt(resumo.vazias)) : ""]
      .filter(Boolean).join(" · ") +
    (resumo.fim ? "" : `<br>${t.painel.analisando(fmt(resumo.varridas), fmt(resumo.total))}`);
}

/** Laudo do inspetor: pede quando a inferência acaba e redesenha (as cores seguem a legenda da régua). */
function desenharLaudo(): void {
  if (!resumo) return desenharSugestao(); // limpa a da aba que saiu
  const de = `${docAtivo()}:${resumo.geracao}`;
  if (de !== laudoDe) {
    laudoDe = de;
    laudo = null;
  }
  if (!laudo && resumo.inferiu)
    void chamar<Laudo | null>("laudo")
      .then((l) => {
        if (!l || de !== laudoDe || laudo) return; // trocou de aba ou reabriu
        laudo = l;
        desenharLaudo();
      })
      .catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
  const cores = resumo.legenda?.variantes.map((v) => v[0]) ?? [];
  $("painel-laudo").innerHTML = laudoHtml(laudo, { cores }, t, fmt);
  desenharSugestao(); // o número de formatos vem do laudo
}

/** Por que a visão sugerida, à direita no rodapé. */
function desenharSugestao(): void {
  const el = $("sugestao");
  if (!resumo) return void (el.innerHTML = "");
  const m = sugerido();
  const d = laudo?.discriminador;
  const formatos = d ? d.variantes.length + d.mais : 0;
  const motivo = m === "arvore" ? t.painel.motivo.arvore : formatos > 1 ? t.painel.motivo.tabela(fmt(formatos)) : t.painel.motivo.tabelaUma;
  el.innerHTML = `${icone("spark")}<span>${t.painel.sugestao(t.painel.modos[m][0], motivo)}</span>`;
}

function desenharInspetor(): void {
  desenharAndamento();
  desenharLaudo();
}

/** Inspetor pedido (vale para todas as abas). Em Relatório e Comparar ele sai: a direita é da prova. */
let inspetorAberto = true;
const semLaudo = () => modo === "resumo" || modo === "diff";
function mostrarInspetor(): void {
  const nada = !!origem() && !registros; // filtro sem resultado: nada a inspecionar
  painel.hidden = !inspetorAberto || semLaudo() || nada;
  inspetorBtn.hidden = semLaudo() || abaAtiva()?.doc == null;
  inspetorBtn.setAttribute("aria-pressed", String(!painel.hidden));
}
/** ⌥⌘I: mostra ou esconde o inspetor. */
function alternarInspetor(): void {
  if (semLaudo()) return;
  inspetorAberto = !inspetorAberto;
  mostrarInspetor();
}

// ---- Campo único da barra (texto ou jq) e cabeçalho do resultado. ----
const consultaEl = $("consulta");
/** Comparar lê dois arquivos: nem busca, nem filtro. */
const semBusca = () => modo === "diff";
const mostrarFiltro = () => void (consultaEl.hidden = semBusca() || !consulta.ativa());
const campo = criarCampo($("busca") as HTMLFormElement, busca, consulta);
function abrirCampo(m: "texto" | "jq"): void {
  if (semBusca()) trocarModo(sugerido());
  campo.focar(m);
}

/** ⌘L: o campo "Ir para linha" no rodapé, só enquanto em uso. */
const irForm = $("ir");
const linhaCampo = $<HTMLInputElement>("linha");
function irParaLinha(): void {
  if (!resumo) return;
  irForm.hidden = false;
  linhaCampo.select();
  linhaCampo.focus();
}
linhaCampo.addEventListener("blur", () => (irForm.hidden = true));
linhaCampo.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  visaoAtual().focus();
});

/** Passo do laudo: abre o modo (e o ponto) que o botão indica. */
async function seguirLaudo(b: HTMLElement): Promise<void> {
  const acao = b.dataset.acao as Acao;
  if (acao === "variante") await focarRegistro(Number(b.dataset.linha));
  else if (acao === "estrutura") {
    trocarModo("estrutura");
    await carregarEstrutura();
    const i = estr?.findIndex((it) => it.indice === Number(b.dataset.indice)) ?? -1;
    if (i >= 0) moverE(i);
  } else trocarModo(acao);
}

arvore.addEventListener("scroll", agendar, { passive: true });
new ResizeObserver(agendar).observe(arvore);
arvore.addEventListener("keydown", (e) => void aoTeclado(e));
linhasEl.addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  const row = alvo.closest<HTMLElement>(".row[data-v]");
  if (!row) return;
  const v = Number(row.dataset.v);
  const l = linhaEm(v);
  sel = v;
  if (alvo.closest("[data-link]") && l) void abrirLinkDe(l, v, avisar);
  if (alvo.closest("[data-cp]") && l) copiarComo(v, "jq", alvo.closest<HTMLElement>("[data-cp]")!);
  else if (alvo.closest("[data-tg]")) void alternar(v);
  else desenhar();
  arvore.focus({ preventScroll: true });
});
linhasEl.addEventListener("dblclick", (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>(".row[data-v]");
  if (row && !(e.target as HTMLElement).closest("[data-tg],[data-cp],[data-link]") && linhaEm(Number(row.dataset.v))?.expansivel)
    void alternar(Number(row.dataset.v));
});
linhasEl.addEventListener("contextmenu", (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>(".row[data-v]");
  if (!row) return;
  e.preventDefault();
  sel = Number(row.dataset.v);
  desenhar();
  menu.abrir(e.clientX, e.clientY, arvore);
});
copiar.addEventListener("click", () => {
  if (modo === "estrutura" || modo === "tabela") {
    const c = modo === "tabela" ? grade.caminho() : estr?.[selE]?.caminho;
    // Caminho da Estrutura já é texto jq (vem do núcleo): copia direto, sem `caminhos`.
    if (c) confirmarCopia(navigator.clipboard.writeText(c).then(() => c), "jq", copiar);
  } else if (atual) copiarComo(sel, "jq", copiar);
});
estruturaEl.addEventListener("keydown", teclaEstrutura);
estruturaLinhas.addEventListener("click", (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
  if (row) moverE(Number(row.dataset.i));
  estruturaEl.focus({ preventScroll: true });
});
estruturaLinhas.addEventListener("dblclick", (e) => {
  if ((e.target as HTMLElement).closest("[data-i]")) void abrirOcorrencia();
});
perfilEl.addEventListener("click", (e) => {
  const l = (e.target as HTMLElement).closest<HTMLElement>("[data-l]");
  if (l) void focarRegistro(Number(l.dataset.l));
  const f = (e.target as HTMLElement).closest<HTMLElement>("[data-filtrar]");
  const it = estr?.[selE];
  if (f && it?.indice != null) {
    const tem = f.dataset.filtrar === "true";
    void filtrarRegistros({ caminho: it.indice, tem }, rotuloFiltro({ caminho: it.caminho, tem, valor: null }, t))
      .catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
  }
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-comum], [data-faixa]");
  const fc = b && it?.indice != null && perfilAtual && faceta(it.indice, it.caminho, perfilAtual, b.dataset, t);
  if (fc) void filtrarRegistros(fc.alvo, fc.rotulo).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
});
verFormatado.addEventListener("click", () => void abrirFormatado());
$("formatado-fechar").addEventListener("click", () => $<HTMLDialogElement>("formatado").close());
textoEl.addEventListener("scroll", () => (quadro ||= requestAnimationFrame(desenhar)), { passive: true });
new ResizeObserver(agendar).observe(textoEl);
textoEl.addEventListener("keydown", (e) => void teclaTexto(e));
textoLinhas.addEventListener("click", (e) => {
  const alvo = e.target as HTMLElement;
  const tl = alvo.closest<HTMLElement>(".tl[data-r]");
  if (!tl) return;
  const b = alvo.closest<HTMLElement>("[data-b]")?.dataset.b;
  void revelar(Number(tl.dataset.r), b === undefined ? 0 : Number(b)).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
  textoEl.focus({ preventScroll: true });
});
textoLinhas.addEventListener("contextmenu", (e) => {
  const alvo = e.target as HTMLElement;
  const tl = alvo.closest<HTMLElement>(".tl[data-r]");
  if (!tl) return;
  e.preventDefault();
  const b = alvo.closest<HTMLElement>("[data-b]")?.dataset.b;
  revelar(Number(tl.dataset.r), b === undefined ? 0 : Number(b)).then(
    () => menu.abrir(e.clientX, e.clientY, textoEl),
    (erro) => (status.textContent = `${t.erro}: ${erro}`),
  );
});
for (const [k, aba] of Object.entries(areas)) aba.addEventListener("click", () => trocarArea(k as Area));
for (const [k, aba] of Object.entries(vistas)) aba.addEventListener("click", () => trocarModo(k as Modo));
// Navegação por teclado: liga o anel de foco do texto do relatório (ver `data-teclado` no CSS).
addEventListener("keydown", (e) => {
  if (e.key === "Tab" || e.key.startsWith("Arrow") || e.altKey) document.documentElement.dataset.teclado = "";
}, true);
addEventListener("pointerdown", () => delete document.documentElement.dataset.teclado, true);
$("areas").addEventListener("keydown", (e) => {
  const area = andar(ORDEM, areaDe(modo), e.key);
  if (!area) return;
  e.preventDefault();
  trocarArea(area);
  areas[area].focus();
});
$("vistas").addEventListener("keydown", (e) => {
  const m = andar<Modo>(AREAS[areaDe(modo)], modo, e.key);
  if (!m) return;
  e.preventDefault();
  trocarModo(m);
  vistas[m as keyof typeof vistas].focus();
});
document.addEventListener("keydown", (e) => {
  const cmd = (e.metaKey || e.ctrlKey) && !e.altKey;
  if (cmd && e.key.toLowerCase() === "g" && resumo) {
    e.preventDefault();
    void (e.shiftKey ? busca.anterior() : busca.proximo()).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
    return;
  }
  if (cmd && !e.shiftKey && e.key.toLowerCase() === "j" && resumo) {
    e.preventDefault();
    abrirCampo("jq");
    return;
  }
  if (cmd && !e.shiftKey && e.key.toLowerCase() === "f" && resumo) {
    e.preventDefault();
    abrirCampo("texto");
    return;
  }
  // Copiar: menu pela tecla de contexto ou ⇧F10; ⇧⌘C copia o caminho jq; ⌘C, o valor (sem texto selecionado).
  const visao = (e.target as HTMLElement).closest<HTMLElement>("#arvore, #texto");
  if (visao && atual && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
    e.preventDefault();
    const r = (document.getElementById(modo === "texto" ? `t${atual.registro}` : `l${sel}`) ?? visao).getBoundingClientRect();
    menu.abrir(r.left + 24, r.bottom, visao);
    return;
  }
  if (cmd && e.key.toLowerCase() === "c" && atual) {
    const vale = e.shiftKey ? !(e.target as HTMLElement).closest("input, textarea") : visao && getSelection()?.isCollapsed !== false;
    if (vale) {
      e.preventDefault();
      copiarComo(sel, e.shiftKey ? "jq" : "valor");
      return;
    }
  }
  // Abas de arquivo: ⌘T nova, ⌘W fecha, ⌘1…9 e Ctrl+Tab / Ctrl+Shift+Tab trocam.
  if (e.ctrlKey && !e.metaKey && !e.altKey && e.key === "Tab") {
    e.preventDefault();
    return ativar(ciclo(lista.length, ativa, e.shiftKey ? -1 : 1));
  }
  if (cmd && !e.shiftKey && e.key.toLowerCase() === "t") {
    e.preventDefault();
    return novaAba();
  }
  if (cmd && !e.shiftKey && e.key.toLowerCase() === "w") {
    e.preventDefault();
    return fecharAba(ativa);
  }
  // No mac, ⌘O e ⌘L vêm do menu Arquivo (evento "menu"); fora dele, daqui.
  if (cmd && !e.shiftKey && !mac && (e.key.toLowerCase() === "o" || e.key.toLowerCase() === "l")) {
    e.preventDefault();
    if (e.key.toLowerCase() === "o") void abrirDialogo();
    else irParaLinha();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === "KeyI") {
    e.preventDefault();
    return alternarInspetor();
  }
  // Visões: ⌥⌘1 Árvore, ⌥⌘2 Texto, ⌥⌘3 Estrutura, ⌥⌘4 Tabela, ⌥⌘5 Exportar, ⌥⌘6 Comparar, ⌥⌘0 Resumo (`code`: com ⌥ o `key` vira outro caractere).
  if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && resumo) {
    const m = ({ Digit1: "arvore", Digit2: "texto", Digit3: "estrutura", Digit4: "tabela", Digit5: "exportar", Digit6: "diff", Digit0: "resumo" } as const)[e.code as "Digit0" | "Digit1" | "Digit2" | "Digit3" | "Digit4" | "Digit5" | "Digit6"];
    if (m) {
      e.preventDefault();
      trocarModo(m);
      visaoAtual().focus(); // pedido explícito: o foco vai mesmo saindo da barra de abas
    }
    return;
  }
  if (e.altKey || e.shiftKey) return;
  if (!(e.metaKey || e.ctrlKey)) return;
  const i = /^[1-9]$/.test(e.key) ? porAtalho(lista.length, Number(e.key)) : null;
  if (i === null) return;
  e.preventDefault();
  ativar(i);
});
$("painel-laudo").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-acao]");
  if (b) seguirLaudo(b).catch((erro) => (status.textContent = `${t.erro}: ${erro}`));
});
inspetorBtn.addEventListener("click", alternarInspetor);
$("ir-menu").addEventListener("click", irParaLinha);
preferencia.addEventListener("change", () => {
  try {
    localStorage.setItem(PREFERENCIA, preferencia.value);
  } catch {} // armazenamento bloqueado: vale só nesta sessão
});
void listen<Andamento & { id: number }>("varredura", ({ payload: p }) => {
  const a = lista.find((x) => x.doc === p.id);
  const ativo = a === abaAtiva();
  const r = ativo ? resumo : a?.resumo;
  // Aviso de arquivo anterior, ou mais velho que o `resumo` já recebido: ignora.
  if (!r || p.geracao !== r.geracao || (p.varridas < r.varridas && !p.fim)) return;
  Object.assign(r, p);
  if (p.inferiu && modo === "diff") diff.inferiu(); // o outro arquivo do par também conta
  if (!ativo) return;
  desenharAndamento();
  desenharLeitura();
  if (p.inferiu && modo === "resumo") relatorio.inferiu();
  if (p.coloriu && modo === "resumo") relatorio.coloriu();
  if (p.inferiu && a) void resumirResultado(a);
  if (p.inferiu) desenharLaudo();
  if (p.inferiu && modo === "estrutura" && !estr) void carregarEstrutura();
  if (p.inferiu && modo === "exportar" && !exportar.temCodigo()) void exportar.mostrar();
  if (p.tabelou) grade.inferiu(); // colunas (ou o motivo) chegam; painel e Tabela redesenham

  regua.andamento(p);
});
void listen<Ordenacao>("ordenacao", ({ payload }) => grade.ordenacao(payload));
void listen<Filtragem>("filtragem", ({ payload }) => {
  const msg = grade.filtragem(payload);
  if (msg && payload.id === docAtivo()) status.textContent = msg;
});
/** Seleciona o registro `r` na visão atual e põe o foco nela; `false` se não existir. */
async function focarRegistro(r: number): Promise<boolean> {
  if (semRegistros()) trocarModo("arvore"); // Estrutura, Tabela e Exportar: na Árvore
  const v = await chamar<number | null>("ir_para", { registro: r });
  if (v === null) return false;
  if (modo === "texto") {
    await selecionar(v);
    textoEl.focus();
  } else {
    mover(v);
    arvore.focus();
  }
  return true;
}

$("ir").addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = Number(($("linha") as HTMLInputElement).value);
  const de = origem(); // num resultado, o número é o da linha no arquivo: vai ao mais próximo
  const r = de && n >= 1 && n <= de.total ? maisPerto(de.linhas, n - 1) : n - 1;
  if (!(Number.isInteger(n) && n >= 1 && (await focarRegistro(r)))) status.textContent = t.foraDoArquivo(String(n), fmt(registros));
});
// Sistema: mac tem barra integrada aos semáforos e atalhos com ⌘; Windows e Linux, moldura nativa e Ctrl.
const so = /Mac/.test(navigator.userAgent) ? "mac" : /Windows/.test(navigator.userAgent) ? "win" : "linux";
const mac = so === "mac";
document.documentElement.dataset.os = so;
const dica = (el: HTMLElement, texto: string) => {
  el.title = tecla(texto);
  el.setAttribute("aria-label", texto.replace(/ \(.*\)$/, ""));
};

// Textos fixos do HTML no idioma do sistema.
document.documentElement.lang = t.lang;
const itemMenu = (id: string, texto: string, atalho = "") =>
  ($(id).innerHTML = `<span>${texto}</span>${atalho ? `<kbd>${tecla(atalho)}</kbd>` : ""}`);
itemMenu("abrir", t.barra.menu.abrir, "⌘O");
itemMenu("abrir-url", t.barra.menu.abrirUrl);
itemMenu("ir-menu", t.barra.menu.irLinha, "⌘L");
itemMenu("tema", t.barra.menu.tema);
dica(inspetorBtn, t.barra.inspetor);
dica($("mais"), t.barra.mais);
for (const k of ORDEM) areas[k].textContent = t.areas.nomes[k];
areas.relatorio.title = AREAS.relatorio.map((m) => t.painel.modos[m][0]).join(" · ");
areas.registros.title = AREAS.registros.map((m) => t.painel.modos[m][0]).join(" · ");
areas.comparar.title = tecla(`${t.painel.modos.diff[1]} (⌥⌘6)`);
for (const [k, b] of Object.entries(vistas)) {
  const [nome, para] = t.painel.modos[k as Modo];
  b.textContent = nome;
  b.title = tecla(`${para} (${b.dataset.tecla})`);
}
$("areas").setAttribute("aria-label", t.areas.rotulo);
for (const k of ["relatorio", "registros"] as const) $(`vistas-${k}`).setAttribute("aria-label", t.areas.vistas(t.areas.nomes[k]));
tabelaEl.setAttribute("aria-label", t.tabela.rotulo);
$("tabela-ordem").querySelector("button")!.textContent = t.tabela.cancelar;
exportarEl.setAttribute("aria-label", t.exportar.rotulo);
diffEl.setAttribute("aria-label", t.diff.rotulo);
estruturaEl.setAttribute("aria-label", t.estrutura.rotulo);
perfilEl.setAttribute("aria-label", t.estrutura.perfil);
listaEl.setAttribute("aria-label", t.abasArquivos.rotulo);
$("nova-aba").setAttribute("aria-label", t.abasArquivos.nova);
$("nova-aba").title = t.abasArquivos.nova;
$("sem-arquivo-titulo").textContent = t.abasArquivos.semArquivo;
$("sem-arquivo-dica").textContent = t.abasArquivos.dica;
$("sem-arquivo-abrir").textContent = t.abrir;
soltar.textContent = t.abasArquivos.soltar;
dica(verFormatado, t.verFormatado);
$("formatado-fechar").setAttribute("aria-label", t.fechar);
textoEl.setAttribute("aria-label", t.textoDoArquivo);
$("rotulo-linha").textContent = t.irParaLinha;
dica(copiar, t.copiarCaminho);
$("menu").setAttribute("aria-label", t.copiar.menu);
for (const f of FORMATOS) document.querySelector(`[data-formato="${f}"] span`)!.textContent = t.copiar[f];
migalhas.setAttribute("aria-label", t.caminhoSelecionado);
arvore.setAttribute("aria-label", t.valoresDoArquivo);
$("painel-titulo").textContent = t.laudo.titulo;
$("painel-rotulo").textContent = t.painel.aoAbrir;
preferencia.innerHTML = opcoes.map((o) => `<option value="${o}">${t.painel.pref[o]}</option>`).join("");
preferencia.value = lerPreferencia();
for (const el of document.querySelectorAll<HTMLElement>("[title]")) el.title = tecla(el.title); // os da busca

// "Mais" (Windows e Linux): Abrir, Abrir URL, Ir para linha e Tema; no mac estão no menu Arquivo.
const acoes = $("acoes");
const maisBtn = $("mais");
function fecharAcoes(foco = false): void {
  acoes.hidden = true;
  maisBtn.setAttribute("aria-expanded", "false");
  if (foco) maisBtn.focus();
}
maisBtn.addEventListener("click", () => {
  if (!acoes.hidden) return fecharAcoes();
  const r = maisBtn.getBoundingClientRect();
  acoes.hidden = false;
  acoes.style.top = `${r.bottom + 4}px`;
  acoes.style.right = `${innerWidth - r.right}px`;
  maisBtn.setAttribute("aria-expanded", "true");
  acoes.querySelector<HTMLElement>("button")!.focus();
});
acoes.addEventListener("click", () => fecharAcoes());
acoes.addEventListener("keydown", (e) => {
  const itens = [...acoes.querySelectorAll<HTMLElement>("button")];
  const i = itens.indexOf(document.activeElement as HTMLElement);
  if (e.key === "Escape") fecharAcoes(true);
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") itens[(i + (e.key === "ArrowDown" ? 1 : itens.length - 1)) % itens.length].focus();
  else return;
  e.preventDefault();
});
document.addEventListener("pointerdown", (e) => {
  if (!acoes.hidden && !acoes.contains(e.target as Node) && !maisBtn.contains(e.target as Node)) fecharAcoes();
});
// Menu Arquivo do mac: o Rust manda o id do botão equivalente.
void listen<string>("menu", ({ payload: id }) => document.getElementById(id)?.click());

$("tema").addEventListener("click", () => {
  const raiz = document.documentElement;
  raiz.dataset.theme = raiz.dataset.theme === "dark" ? "light" : "dark";
});
if (matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.dataset.theme = "dark";

async function abrirDialogo(): Promise<void> {
  // O diálogo roda no Rust: o que o usuário escolhe fica concedido lá (ver `autorizado`).
  for (const c of await invoke<string[]>("escolher", { extensoes: EXTENSOES })) await abrirEmAba(c);
}
$("abrir").addEventListener("click", () => void abrirDialogo());
$("sem-arquivo-abrir").addEventListener("click", () => void abrirDialogo());

// ---- Abrir URL (ou cURL colado): só por ação explícita. O Rust baixa para o cache, com o método
// e os cabeçalhos colados e nada mais, e devolve o caminho já concedido. ----
const urlDialogo = $<HTMLDialogElement>("url");
const urlEntrada = $<HTMLTextAreaElement>("url-entrada");
function abrirUrlDialogo(): void {
  urlDialogo.showModal();
  urlEntrada.focus();
}
// O cURL pode trazer credencial: não fica no campo depois de fechar.
urlDialogo.addEventListener("close", () => (urlEntrada.value = ""));
$("url-fechar").addEventListener("click", () => urlDialogo.close());
urlEntrada.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $<HTMLFormElement>("url-form").requestSubmit();
  }
});
$("url-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const entrada = urlEntrada.value.trim();
  urlDialogo.close();
  if (entrada) void abrirUrl(entrada);
});
$("abrir-url").addEventListener("click", abrirUrlDialogo);
$("sem-arquivo-url").addEventListener("click", abrirUrlDialogo);
for (const [id, texto] of [["sem-arquivo-url", t.url.botao], ["url-titulo", t.url.titulo],
  ["url-rotulo", t.url.rotulo], ["url-dica", t.url.dica], ["url-baixar", t.url.baixar]])
  $(id).textContent = texto;
$("url-fechar").setAttribute("aria-label", t.fechar);

/** Baixa `entrada` (progresso e Cancelar na aba ativa) e abre o resultado numa aba.
 * `http`: o usuário confirmou baixar sem cifra. */
async function abrirUrl(entrada: string, http = false): Promise<void> {
  const a = abaAtiva()!;
  const abertura = await chamar<number>("nova_abertura");
  abrindo.set(a, abertura);
  mostrarCancelar();
  a.status = status.textContent = t.url.baixando("0");
  let b: { caminho: string; nome: string };
  try {
    b = await chamar<typeof b>("baixar_url", { entrada, http, abertura }).finally(() => {
      if (abrindo.get(a) === abertura) abrindo.delete(a);
      mostrarCancelar();
    });
  } catch (erro) {
    if (String(erro) === "jasao:http" && !http && (await ask(t.url.http, { title: t.url.httpTitulo, kind: "warning" })))
      return abrirUrl(entrada, true);
    a.status = erroAoAbrir(erro);
    if (a === abaAtiva()) status.textContent = a.status;
    return;
  }
  await abrirEmAba(b.caminho, b.nome);
}
void listen<{ abertura: number; lidos: number }>("baixando", ({ payload: p }) => {
  for (const [a, abertura] of abrindo) {
    if (abertura !== p.abertura) continue;
    a.status = t.url.baixando(fmt(Math.floor(p.lidos / 2 ** 20)));
    if (a === abaAtiva()) status.textContent = a.status;
  }
});

// Arrastar arquivos para a janela: cada aceito numa aba; o resto vira aviso no status, sem aba.
void getCurrentWebview().onDragDropEvent(async ({ payload: p }) => {
  soltar.hidden = p.type !== "enter" && p.type !== "over";
  if (p.type !== "drop" || !p.paths.length) return;
  const { abrir, recusados, pastas } = triar(p.paths, await invoke<boolean[]>("pastas", { caminhos: p.paths }));
  const nome = (c: string) => c.split(/[\\/]/).pop() ?? c;
  for (const c of abrir) await abrirEmAba(c);
  // Uma pasta só, com um arquivo à mostra: linha do tempo dela na vista Diff.
  const linha = pastas.length === 1 && !abrir.length && resumo ? pastas.pop()! : null;
  if (linha) {
    trocarModo("diff");
    diff.linhaDoTempo(linha);
  }
  const avisos = [
    recusados.length ? t.abasArquivos.recusados(recusados.map(nome).join(", ")) : "",
    pastas.length ? t.abasArquivos.pastas(pastas.map(nome).join(", ")) : "",
  ].filter(Boolean);
  if (avisos.length) status.textContent = [abrir.length ? abaAtiva()?.status : "", ...avisos].filter(Boolean).join(" · ");
});

criarRecentes($("recentes"), (c) => void abrirPedido(c), avisar);
criarRecentes($("df-recentes"), (c) => void compararCom(() => abrirPedido(c)), avisar);

/** Do Diff vazio: abre o outro arquivo e volta ao Diff da aba de onde saiu (abrir troca de aba e de vista). */
async function compararCom(abrir: () => Promise<unknown>): Promise<void> {
  const volta = abaAtiva();
  await abrir();
  await preparando;
  const i = volta ? lista.indexOf(volta) : -1;
  if (i >= 0 && i !== ativa) ativar(i);
}

// Pedidos do sistema com o app aberto (Finder, "Abrir com", menu Arquivo › Abrir recente,
// 2ª instância): o aviso não leva caminho; cada um sai da fila uma vez, numa aba.
void listen("abrir-arquivos", async () => {
  for (const c of await invoke<string[]>("arquivos_pedidos")) await abrirPedido(c);
});

// Na abertura: os arquivos pedidos pelo sistema, cada um numa aba; sem nenhum, os exemplos embutidos.
lista = [abaVazia()];
ativar(0);
invoke<string[]>("arquivos_iniciais").then(async (pedidos) => {
  const iniciais = pedidos.length ? pedidos : EXEMPLOS;
  for (const c of iniciais) await (pedidos.length ? abrirPedido(c) : abrirEmAba(c));
  const j = lista.findIndex((a) => a.arquivo === iniciais[0]);
  if (j >= 0 && j !== ativa) ativar(j);
});
