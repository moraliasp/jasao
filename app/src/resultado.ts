// Painel do resultado: com um filtro aberto, o inspetor mostra o registro escolhido por inteiro, a
// linha de onde ele veio e o passo para o próximo. O texto vem formatado do núcleo.
import { copiarTexto } from "./copiar";
import { chamar, docAtivo } from "./doc";
import { t } from "./i18n";
import { icone, linhaHtml } from "./texto.ts";

/** Um registro maior que isto fica no "Ver formatado": o painel é para ler, não para rolar sem fim. */
const MAX = 20_000;

export interface Opcoes {
  fmt(n: number): string;
  /** O número do registro no arquivo do usuário, a partir de 0. */
  linha(registro: number): number;
  proximo(): void;
  inteiro(registro: number): void;
  erro(e: unknown): string;
}

export function criarResultado(el: HTMLElement, o: Opcoes) {
  const r = t.resultado;
  let mostrado = "";
  let texto = "";
  let volta = 0;
  let aberto = 0;
  el.innerHTML = `<h2 class="ih"></h2><p class="sub"></p><pre tabindex="0"></pre>
    <div class="acts"><button class="btn forte" type="button" data-copiar>${icone("copy")}<span aria-live="polite">${r.copiar}</span></button><button class="btn" type="button" data-proximo>${r.proximo}</button></div>
    <button class="lk" type="button" data-inteiro hidden>${r.inteiro}</button>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const [titulo, sub, pre] = [q("h2"), q(".sub"), q("pre")];
  const copiar = q<HTMLButtonElement>("[data-copiar]");
  const proximo = q<HTMLButtonElement>("[data-proximo]");
  const inteiro = q("[data-inteiro]");
  pre.setAttribute("aria-label", r.registro);

  copiar.addEventListener("click", () => {
    copiarTexto(texto).then(() => {
      const s = copiar.querySelector("span")!;
      s.textContent = t.copiado;
      clearTimeout(volta);
      volta = window.setTimeout(() => (s.textContent = r.copiar), 1500);
    }, (e) => (sub.textContent = o.erro(e)));
  });
  proximo.addEventListener("click", o.proximo);
  inteiro.addEventListener("click", () => o.inteiro(aberto));

  return {
    /** Mostra o registro `i` de `n`; `null` fecha o painel. `versao` muda quando o documento muda.
     * `tem`: há um próximo na visão em uso. */
    mostrar(i: number | null, n: number, versao: number, tem: boolean): void {
      el.hidden = i === null;
      if (i === null) return void (mostrado = "");
      proximo.disabled = !tem;
      const de = `${docAtivo()}:${versao}:${i}:${n}`;
      if (de === mostrado) return;
      mostrado = de;
      aberto = i;
      copiar.disabled = true; // até o texto deste registro chegar
      titulo.textContent = t.linha(o.fmt(o.linha(i)));
      sub.textContent = r.posicao(o.fmt(i + 1), o.fmt(n));
      chamar<{ texto: string; truncado: boolean }>("formatado", { registro: i })
        .then((f) => {
          if (mostrado !== de) return;
          texto = f.texto;
          copiar.disabled = false;
          const curto = f.texto.length > MAX ? f.texto.slice(0, f.texto.lastIndexOf("\n", MAX)) : f.texto;
          pre.hidden = false;
          pre.innerHTML = linhaHtml(curto, 0, null, () => "");
          pre.scrollTop = 0;
          copiar.hidden = f.truncado; // pedaço de registro não se cola como registro
          inteiro.hidden = curto === f.texto && !f.truncado;
        })
        .catch((e) => {
          if (mostrado !== de) return;
          pre.hidden = copiar.hidden = inteiro.hidden = true;
          sub.textContent += ` ${o.erro(e)}`;
        });
    },
  };
}
