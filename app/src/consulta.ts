// Consulta jq. O Rust roda o filtro sobre o arquivo original em 2º plano (`consultar`) e grava
// os resultados num JSONL temporário, que abre no lugar do arquivo; "Voltar ao arquivo" reabre
// o original e apaga o temporário (`fechar_consulta`). Cada documento (aba) tem a sua consulta.
// Ao vivo: digitar roda o filtro depois de uma pausa (`ESPERA`); o Rust cancela a anterior. O
// resultado aberto ganha um cabeçalho (o que ele é e de onde veio) e sai pelo "Salvar como…" (`salvar_como`, fonte jq).
import { listen } from "@tauri-apps/api/event";
import { chamar } from "./doc";
import { alternarFiltro, CHAVE_FILTROS, lerFiltros } from "./filtros";
import { erroDoRust, t, tecla } from "./i18n";
import { type Lugar, lugar, type Origem } from "./jq";
import type { Relatorio } from "./relatorio";
import { emTexto, enumerar, par, valorLido, dado } from "./relatorio";
import { escAtributo, indiceDe, visivel } from "./texto";
import { eventoVale } from "./geracao";

interface Andamento {
  id: number;
  geracao: number;
  resultados: number;
  linhas: number;
  total: number;
  erros: number;
  primeiro_erro: [number, string] | null;
  fim: boolean;
  cancelado: boolean;
  arquivo: string | null;
  falha: string | null;
  cortado: boolean; // a saída passou do teto: resultado parcial
}
interface Falha { inicio: number; fim: number; linha: number; coluna: number; mensagem: string }

export interface Opcoes {
  /** Caminho do arquivo aberto agora na aba ativa. */
  aberto(): string | null;
  /** Abre `caminho` no documento `id` (resultado ou original), mesmo que a aba não seja a ativa. */
  abrir(caminho: string, id: number): Promise<void>;
  /** Esc sem consulta rodando, ou volta ao arquivo: foco de volta à visão. */
  voltar(): void;
  /** Filtro, andamento ou resultado mudou: o campo e o cabeçalho se redesenham. */
  mudou(): void;
  /** Mostra o filtro no campo, para editar (o cabeçalho tem um botão para isso). */
  editar(): void;
  fmt(n: number): string;
}

/** Pausa na digitação antes de rodar ao vivo. */
const ESPERA = 400;

/** `form` é o campo da barra; `cab`, o cabeçalho do resultado acima da visão. */
export function criarConsulta(form: HTMLFormElement, cab: HTMLElement, o: Opcoes) {
  const campo = form.querySelector<HTMLInputElement>("input")!; // só para pôr o cursor no erro
  const info = form.querySelector<HTMLElement>("[data-info=jq]")!;
  const tituloEl = cab.querySelector<HTMLElement>("h2")!;
  const subEl = cab.querySelector<HTMLElement>(".sub")!;
  const filtroBtn = cab.querySelector<HTMLButtonElement>("[data-filtro]")!;
  const avisoEl = cab.querySelector<HTMLElement>(".info")!;
  const cancelarBtn = cab.querySelector<HTMLButtonElement>("[data-cancelar]")!;
  const voltarBtn = cab.querySelector<HTMLButtonElement>("[data-voltar]")!;
  const anonBtn = form.querySelector<HTMLButtonElement>("[data-anonimizar]")!;
  const anonimizar = () => anonBtn.getAttribute("aria-pressed") === "true";
  const salvarBtn = form.querySelector<HTMLButtonElement>("[data-salvar]")!;
  const sugestoes = form.querySelector<HTMLDataListElement>("datalist")!;

  /** Consulta de um documento. */
  interface Estado {
    id: number;
    filtro: string; // o do campo
    rodado: string; // o último que foi ao Rust
    ultimo: string; // o que estava em uso ao voltar ao arquivo: reaparece ao pedir jq de novo
    geracao: number;
    esperando: boolean; // `consultar` em voo: só vale evento de geração nova
    rodando: boolean;
    fonte: string | null; // arquivo sobre o qual a consulta em curso roda
    original: string | null; // arquivo de onde veio o resultado aberto
    resultado: string | null; // temporário aberto agora
    n: number; // resultados do que está aberto
    titulo: string; // HTML: o que os resultados são
    sub: string; // de onde vieram
    msg: string;
    erro: boolean;
  }
  const novo = (id: number): Estado => ({
    id, filtro: "", rodado: "", ultimo: "", geracao: 0, esperando: false, rodando: false, fonte: null, original: null, resultado: null, n: 0, titulo: "", sub: "", msg: "", erro: false,
  });
  const estados = new Map<number, Estado>();
  let s: Estado | null = null; // o da aba ativa (null: aba vazia)

  /** Guarda a mensagem de `e` e, se for a aba ativa, mostra. */
  function mostrar(e: Estado | null, msg: string, erro = false): void {
    if (e) Object.assign(e, { msg, erro });
    if (e !== s) return;
    const aberto = !!s?.resultado;
    info.textContent = aberto && !s!.rodando && !erro ? t.consulta.resultados(s!.n, o.fmt(s!.n)) : "";
    tituloEl.hidden = !aberto;
    tituloEl.innerHTML = s?.titulo ?? "";
    subEl.textContent = aberto ? s!.sub : "";
    filtroBtn.hidden = !aberto;
    filtroBtn.textContent = s?.rodado ?? "";
    avisoEl.textContent = msg;
    avisoEl.classList.toggle("err", erro);
    cancelarBtn.hidden = !s?.rodando;
    voltarBtn.hidden = !s || s.rodando || s.original === null;
    marcarSalvo();
    if (s) o.mudou(); // sem documento a tela ainda está sendo montada
  }

  // Filtros salvos. Armazenamento bloqueado: a lista fica só nesta execução.
  let filtros: string[] = [];
  try {
    filtros = lerFiltros(localStorage.getItem(CHAVE_FILTROS));
  } catch {}
  function desenharFiltros(): void {
    sugestoes.replaceChildren(
      ...filtros.map((f) => {
        const op = document.createElement("option");
        op.value = f; // texto do usuário: nunca como HTML
        return op;
      }),
    );
    marcarSalvo();
  }
  function marcarSalvo(): void {
    const filtro = s?.filtro ?? "";
    const salvo = filtros.includes(filtro);
    salvarBtn.setAttribute("aria-pressed", String(salvo));
    salvarBtn.disabled = !filtro.trim();
    salvarBtn.title = salvo ? t.consulta.esquecer : t.consulta.salvar;
    salvarBtn.setAttribute("aria-label", salvarBtn.title);
  }

  /** "Estão nas linhas 3, 9 e 20." */
  function frase(l: Lugar, n: number): string {
    if (l.tipo === "linhas") return t.consulta.nasLinhas(n, l.linhas.length, emTexto(enumerar(l.linhas.map(o.fmt), t.consulta.e)));
    if (l.tipo === "trecho") return t.consulta.noTrecho(o.fmt(l.de), o.fmt(l.ate));
    return t.consulta.noArquivo(l.menos.map(([a, b]) => t.consulta.entre(o.fmt(a), o.fmt(b))).join(` ${t.consulta.e} `));
  }

  let espera: ReturnType<typeof setTimeout> | undefined;

  /** `aoVivo`: veio da digitação; erro de sintaxe aparece, mas o cursor fica onde está. */
  async function rodar(aoVivo = false): Promise<void> {
    clearTimeout(espera);
    const e = s;
    const caminho = e?.original ?? o.aberto();
    if (!e || !e.filtro.trim() || !caminho) return;
    if (aoVivo && e.filtro === e.rodado && (e.rodando || e.resultado)) return;
    Object.assign(e, { rodado: e.filtro, fonte: caminho, rodando: true, esperando: true });
    mostrar(e, t.consulta.rodando);
    try {
      const g = await chamar<number>("consultar", { id: e.id, filtro: e.filtro, caminho, anonimizar: anonimizar() });
      if (g > e.geracao) e.geracao = g;
    } catch (x) {
      e.rodando = false;
      const f = (x as { falhas?: Falha[]; mensagem?: string }).falhas?.[0];
      if (!f) return mostrar(e, `${t.erro}: ${erroDoRust((x as { mensagem?: string }).mensagem ?? x)}`, true);
      mostrar(e, t.consulta.sintaxe(f.linha, f.coluna, f.mensagem), true);
      if (e !== s || aoVivo) return;
      const i = indiceDe(e.filtro, f.linha, f.coluna);
      campo.focus();
      campo.setSelectionRange(i, i + Math.max(1, f.fim - f.inicio));
    } finally {
      e.esperando = false;
    }
  }

  async function fim(e: Estado, p: Andamento): Promise<void> {
    e.rodando = false;
    if (p.falha) return mostrar(e, `${t.erro}: ${erroDoRust(p.falha)}`, true);
    if (p.cancelado || !p.arquivo) return mostrar(e, t.consulta.cancelada);
    e.original ??= e.fonte;
    e.resultado = p.arquivo;
    const contagem = t.consulta.resultados(p.resultados, o.fmt(p.resultados));
    Object.assign(e, { n: p.resultados, titulo: escAtributo(contagem), sub: "" });
    await o.abrir(p.arquivo, e.id);
    const erro = p.primeiro_erro;
    mostrar(
      e,
      [
        p.cortado ? t.consulta.cortada : "",
        erro ? t.consulta.erros(o.fmt(p.erros), o.fmt(erro[0] + 1), erro[1].startsWith("JSON inválido") ? t.consulta.jsonInvalido : erro[1]) : "",
      ].filter(Boolean).join(" · "),
    );
  }

  async function voltar(e: Estado): Promise<void> {
    const c = e.original;
    if (!c) return;
    Object.assign(e, { original: null, resultado: null, filtro: "", ultimo: e.rodado });
    mostrar(e, "");
    await o.abrir(c, e.id);
    void chamar("fechar_consulta", { id: e.id });
    if (e === s && document.activeElement !== campo) o.voltar();
  }

  /** Tira o filtro: cancela o que roda e volta ao arquivo. */
  function limpar(): void {
    clearTimeout(espera);
    if (!s) return;
    s.filtro = "";
    if (s.original) return void voltar(s);
    if (s.rodando) void chamar("fechar_consulta", { id: s.id });
    s.rodando = false;
    mostrar(s, "");
  }

  /** Cancelar não recebe `fim` (a geração já mudou); o resultado anterior, se aberto, foi apagado. */
  async function cancelar(e: Estado): Promise<void> {
    e.rodando = false;
    if (e.resultado) await voltar(e);
    else void chamar("fechar_consulta", { id: e.id });
    mostrar(e, t.consulta.cancelada);
  }

  salvarBtn.addEventListener("click", () => {
    filtros = alternarFiltro(filtros, s?.filtro ?? "");
    try {
      localStorage.setItem(CHAVE_FILTROS, JSON.stringify(filtros));
    } catch {}
    desenharFiltros();
  });
  cancelarBtn.addEventListener("click", () => s && void cancelar(s));
  voltarBtn.addEventListener("click", () => s && void voltar(s));
  filtroBtn.addEventListener("click", () => o.editar());
  anonBtn.addEventListener("click", () => {
    anonBtn.setAttribute("aria-pressed", String(!anonimizar()));
    if (s?.filtro.trim()) void rodar(); // o resultado na tela era do outro modo
  });

  void listen<Andamento>("consulta", ({ payload: p }) => {
    const e = estados.get(p.id);
    if (!e || !eventoVale(e, p.geracao)) return;
    e.geracao = p.geracao;
    if (p.fim) return void fim(e, p);
    mostrar(e, t.consulta.andamento(o.fmt(p.resultados), Math.floor((p.linhas / Math.max(1, p.total)) * 100)));
  });

  // Textos fixos.
  cab.setAttribute("aria-label", t.consulta.cabecalho);
  filtroBtn.title = tecla(t.consulta.editar);
  cancelarBtn.textContent = t.consulta.cancelar;
  voltarBtn.textContent = t.consulta.voltar;
  anonBtn.title = t.consulta.anonimizar;
  anonBtn.setAttribute("aria-label", t.consulta.anonimizar);
  desenharFiltros();
  mostrar(null, "");

  return {
    filtro: () => s?.filtro ?? "",
    invalido: () => !!s?.erro,
    comResultado: () => !!s?.original,
    rodar: () => void rodar(),
    limpar,
    /** O filtro mudou no campo: roda depois de uma pausa; vazio volta ao arquivo. */
    digitar(filtro: string): void {
      if (!s) return;
      s.filtro = filtro;
      if (s.erro) mostrar(s, "");
      else marcarSalvo();
      clearTimeout(espera);
      espera = setTimeout(() => (filtro.trim() ? void rodar(true) : limpar()), ESPERA);
    },
    /** Entrou em jq sem filtro: começa pelo texto do campo ou pelo último usado, sem rodar. */
    sugerir(texto: string): void {
      if (!s) return;
      s.filtro = texto || s.ultimo;
      if (texto) this.digitar(texto);
      else marcarSalvo();
    },
    esc(): void {
      if (s?.rodando) void cancelar(s);
      else o.voltar();
    },
    /** De que linhas vieram os resultados abertos no documento `id`. */
    veio(id: number, origem: Origem | null): void {
      const e = estados.get(id);
      const onde = origem && lugar(origem);
      if (!e?.resultado || !onde) return;
      e.sub = frase(onde, e.n);
      mostrar(e, e.msg, e.erro);
    },
    /** O relatório do resultado saiu: o título diz o que os resultados têm em comum. */
    resumir(id: number, r: Relatorio): void {
      const e = estados.get(id);
      if (!e?.resultado || e.n < 2) return;
      const n = o.fmt(e.n);
      const p = r.problemas[0];
      const unico = r.formatos.length === 1 && !r.formatos_mais && r.formatos[0].registros === e.n;
      const html = (f: ReturnType<typeof par>) => f.map((x) => (x.dado ? `<code>${visivel(x.texto)}</code>` : escAtributo(x.texto))).join("");
      if (p?.n === e.n) {
        // O que marca o erro e o valor que mais conta sobre ele; a lista inteira está no Relatório.
        const mais = [...p.juntos].sort((a, b) => b.valor.length - a.valor.length).slice(0, 1);
        e.titulo = t.consulta.mesmoErro(n, html(enumerar([p, ...mais].map(par), t.consulta.e)));
      }
      else if (unico) e.titulo = t.consulta.mesmoFormato(n, html([dado(valorLido(r.formatos[0].valor))]));
      else return;
      mostrar(e, e.msg, e.erro);
    },
    /** Para o "Salvar como": o arquivo do usuário (o original, com resultado aberto) e o filtro
     * jq (o que gerou o resultado aberto, ou o do campo). */
    fonte(): { original: string | null; jq: string | null } {
      if (!s) return { original: null, jq: null };
      const jq = (s.original ? s.rodado : s.filtro).trim();
      return { original: s.original, jq: jq || null };
    },
    /** Um arquivo abriu no documento `id`: se não foi o resultado, a consulta dele deixa de valer. */
    abriu(caminho: string, id: number): void {
      const e = estados.get(id);
      if (!e || caminho === e.resultado || caminho === e.original) return;
      if (e.original || e.rodando) void chamar("fechar_consulta", { id });
      Object.assign(e, { original: null, resultado: null, rodando: false });
      mostrar(e, "");
    },
    /** Troca de aba: mostra a consulta do documento `id` (nova, se ainda não houver). */
    usar(id: number | null): void {
      clearTimeout(espera); // a pausa era da aba que sai
      if (id === null) s = null;
      else {
        if (!estados.has(id)) estados.set(id, novo(id));
        s = estados.get(id)!;
      }
      mostrar(s, s?.msg ?? "", s?.erro);
    },
    /** Há o que dizer na aba ativa (resultado aberto, rodando, erro ou aviso): o cabeçalho fica. */
    ativa: (): boolean => !!s && (s.original !== null || s.rodando || !!s.msg),
    /** Aba fechada: esquece a consulta dela (o Rust apaga o temporário ao fechar o documento). */
    fechar: (id: number) => void estados.delete(id),
  };
}
