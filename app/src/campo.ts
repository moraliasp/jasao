// O campo único da barra: procura texto ou roda um filtro jq. Dono do <input>; `busca.ts` e
// `consulta.ts` são os motores e só recebem o que foi digitado. O modo muda sozinho quando o texto
// vira um filtro (`ehJq`), e só volta com o campo vazio: não pula enquanto se digita. Cada documento
// (aba) tem o seu modo.
import type { criarBusca } from "./busca";
import type { criarConsulta } from "./consulta";
import { t, tecla } from "./i18n";
import { ehJq } from "./jq";

type Modo = "texto" | "jq";
interface Estado { modo: Modo; manual: boolean } // manual: escolhido no botão; vale até esvaziar

export function criarCampo(form: HTMLFormElement, busca: ReturnType<typeof criarBusca>, consulta: ReturnType<typeof criarConsulta>) {
  const campo = form.querySelector<HTMLInputElement>("input")!;
  const modoBtn = form.querySelector<HTMLButtonElement>("[data-modo-campo]")!;
  const novo = (): Estado => ({ modo: "texto", manual: false });
  const estados = new Map<number, Estado>();
  let s = novo();

  /** Veste o campo com o modo; `valor` só troca se for outro, para não mexer no cursor. */
  function vestir(): void {
    const jq = s.modo === "jq";
    const valor = jq ? consulta.filtro() : busca.termo();
    if (campo.value !== valor) campo.value = valor;
    form.dataset.modo = s.modo;
    modoBtn.textContent = jq ? t.campo.jq : t.campo.texto;
    const para = jq ? t.campo.paraTexto : t.campo.paraJq;
    modoBtn.title = tecla(para);
    modoBtn.setAttribute("aria-label", para.replace(/ \(.*\)$/, ""));
    campo.setAttribute("aria-label", jq ? t.consulta.rotulo : t.busca.rotulo);
    campo.placeholder = jq ? t.consulta.dica : consulta.comResultado() ? t.campo.noResultado : t.campo.dica;
    campo.setAttribute("aria-invalid", String(jq && consulta.invalido()));
    if (jq) campo.setAttribute("list", "filtros-salvos");
    else campo.removeAttribute("list");
  }

  function trocar(modo: Modo, manual: boolean): void {
    if (modo !== s.modo) {
      const texto = campo.value;
      if (modo === "jq") {
        busca.digitar("");
        if (!consulta.filtro()) consulta.sugerir(ehJq(texto) ? texto : "");
      } else if (!consulta.comResultado()) {
        // Com resultado aberto, o filtro fica e o campo procura dentro dele.
        consulta.limpar();
        busca.digitar(texto);
      }
      s.modo = modo;
    }
    s.manual = manual;
    vestir();
  }

  function focar(): void {
    campo.focus();
    campo.select();
  }

  campo.addEventListener("input", () => {
    const v = campo.value;
    if (!v) s.manual = false;
    if (s.modo === "jq") {
      consulta.digitar(v);
      if (!v) s.modo = "texto";
    } else if (!s.manual && !busca.regex() && ehJq(v)) {
      busca.digitar("");
      consulta.digitar(v);
      s.modo = "jq";
    } else busca.digitar(v);
    vestir();
  });
  campo.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (s.modo === "jq") consulta.esc();
      else busca.esc();
    } else if (e.key === "Enter" && e.shiftKey && s.modo === "texto") {
      e.preventDefault(); // Shift+Enter não envia o form em todo WebView
      void busca.anterior();
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (s.modo === "jq") consulta.rodar();
    else void busca.proximo();
  });
  modoBtn.addEventListener("click", () => {
    trocar(s.modo === "jq" ? "texto" : "jq", true);
    focar();
  });

  form.setAttribute("aria-label", t.campo.rotulo);
  vestir();

  return {
    focar(modo: Modo): void {
      trocar(modo, true);
      focar();
    },
    /** O motor mudou por fora do campo (voltou ao arquivo, erro, troca de filtro). */
    atualizar(): void {
      if (s.modo === "jq" && !consulta.filtro() && document.activeElement !== campo) Object.assign(s, novo());
      vestir();
    },
    /** Troca de aba. Chamar depois de `usar` dos motores. */
    usar(id: number | null): void {
      s = (id === null ? undefined : estados.get(id)) ?? novo();
      if (id !== null) estados.set(id, s);
      vestir();
    },
    fechar: (id: number) => void estados.delete(id),
  };
}
