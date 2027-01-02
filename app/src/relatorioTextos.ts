// Frases do relatório em pt-BR e inglês. Cada função é uma afirmação; `relatorio.ts` escolhe quais
// entram. Número até dez sai por extenso, com o gênero do que ele conta.
import { f, type Frase, type Parte } from "./relatorio.ts";

type Unidade = "linha" | "registro" | "documento";

const fmtPt = new Intl.NumberFormat("pt-BR");
const PT = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];
/** Até dez por extenso, com o gênero do que se conta. */
export const porExtenso = (x: number, fem = false) =>
  x > 10 ? fmtPt.format(x) : fem && x === 1 ? "uma" : fem && x === 2 ? "duas" : PT[x];
const n = porExtenso;
const TIPOS_PT: Record<string, string> = {
  numero: "número", texto: "texto", booleano: "booleano", objeto: "objeto", lista: "lista",
};
const MOTIVOS_PT: Record<string, string> = {
  virgula_sobrando: "vírgula sobrando no fim",
  falta_virgula: "falta uma vírgula",
  falta_valor: "falta um valor",
  falta_dois_pontos: "faltam os dois-pontos depois da chave",
  chave_sem_aspas: "chave sem aspas",
  aspas_simples: "aspas simples no lugar de aspas duplas",
  valor_invalido: "valor que não existe em JSON",
  numero_invalido: "número mal escrito",
  texto_sem_fechamento: "texto sem a aspa de fechamento",
  escape_invalido: "escape inválido dentro de texto",
  controle_em_texto: "caractere de controle dentro de texto",
  conteudo_depois: "conteúdo sobrando depois do valor",
  utf8_invalido: "texto fora de UTF-8",
  linha_truncada: "cortado antes do fim",
  aninhamento: "aninhamento fundo demais",
  virgula_decimal: "vírgula decimal no lugar do ponto",
  comentario: "comentário, que não existe em JSON",
};

export const relatorioPt = {
  fmt: (x: number) => fmtPt.format(x),
  pct: (x: number) => (x > 0 && x < 0.01 ? "menos de 1%" : `${Math.round(x * 100)}%`),
  e: "e",
  titulos: {
    quebrado: "O que está quebrado",
    vazias: "Linhas vazias",
    atencao: "O que chama atenção",
    campos: "Detalhes dos campos",
    formatos: "Os formatos",
    partes: "As partes",
  },

  vazio: (a: Parte): Frase => f`${a} está vazio`,
  porque: (motivo: Parte): Frase => f`O motivo: ${motivo}.`,
  vazioAbertura: f`Não há nenhum registro para ler.`,
  documentoQuebra: (a: Parte, linha: number): Frase => f`${a} quebra na linha ${fmtPt.format(linha)}`,
  nadaValido: (a: Parte): Frase => f`Nenhuma linha de ${a} é JSON válido`,
  mistura: (x: number) => `mistura ${n(x)} formatos`,
  registros: (x: number) => `tem ${n(x)} ${x === 1 ? "registro" : "registros"}`,
  objeto: (x: number) => (x ? `é um objeto com ${n(x, true)} ${x === 1 ? "parte" : "partes"}` : "é um JSON único"),
  temQuebradas: (u: Unidade, x: number): Frase =>
    u === "linha" ? f`${n(x, true)} ${x === 1 ? "linha quebrada" : "linhas quebradas"}` : f`quebra antes do fim`,
  tem: "tem",
  listaCortada: f`É uma lista, lida só até o ponto em que quebra.`,
  temProblema: (x: number, par: Frase): Frase => f`tem ${n(x)} ${x === 1 ? "registro" : "registros"} com ${par}`,
  sendoProblema: (x: number, de: number, par: Frase): Frase => f`${x === de && x > 1 ? "todos" : n(x)} com ${par}`,
  lidas: (u: Unidade, x: number): Frase =>
    u === "linha"
      ? x === 1 ? f`É uma linha só.` : f`São ${n(x, true)} linhas, lidas até o fim.`
      : x === 1 ? f`É uma lista com um registro.` : f`É uma lista com ${n(x)} registros.`,
  documentoLido: f`É um JSON único, lido até o fim.`,
  semAchado: "Nenhuma regra do relatório encontrou problema.",

  umaQuebrada: (linha: number, motivo: string): Frase => f`a linha ${fmtPt.format(linha)} não é JSON válido: ${motivo}.`,
  listaQuebra: (linha: number, motivo: string, lidos: number): Frase =>
    f`a lista quebra na linha ${fmtPt.format(linha)}: ${motivo}. Antes disso ${lidos === 1 ? "foi lido um registro" : `foram lidos ${n(lidos)} registros`}.`,
  motivos: (x: number, ms: [string, number][]): Frase => {
    const ini = `${n(x, true)} linhas não são JSON válido`;
    if (ms.length === 1) return f`${ini}, todas pelo mesmo motivo: ${relatorioPt.motivo(ms[0][0])}.`;
    if (ms.every((m) => m[1] === 1)) return f`${ini}, cada uma por um motivo.`;
    return f`${ini}. O motivo mais comum, em ${n(ms[0][1], true)}: ${relatorioPt.motivo(ms[0][0])}.`;
  },
  motivo: (c: string) => MOTIVOS_PT[c] ?? "JSON inválido",
  umaVazia: (linha: number): Frase => f`a linha ${fmtPt.format(linha)} está vazia e foi pulada.`,
  vazias: (x: number): Frase => f`${n(x, true)} linhas estão vazias e foram puladas.`,

  problema: (x: number, de: number, par: Frase): Frase =>
    x === de && x > 1 ? f`todos os ${n(x)} registros têm ${par}` : f`${n(x)} ${x === 1 ? "registro tem" : "registros têm"} ${par}`,
  naPosicao: (u: Unidade, x: number) => (u === "linha" ? `na linha ${fmtPt.format(x)}` : `na posição ${fmtPt.format(x)}`),
  todosDoFormato: (x: Parte): Frase => f`todos do formato ${x}`,
  todosCom: (xs: Frase): Frase => f`todos com ${xs}`,
  concentrados: (x: number, de: number): Frase =>
    x === de ? f`todos estão` : f`${n(x)} dos ${n(de)} ${x === 1 ? "está" : "estão"}`,
  nenhum: "Nenhum aparece",
  entre: (u: Unidade, a: number, b: number): Frase =>
    u === "linha" ? f`entre as linhas ${fmtPt.format(a)} e ${fmtPt.format(b)}` : f`entre os registros ${fmtPt.format(a)} e ${fmtPt.format(b)}`,
  trecho: (x: Parte, onde: Frase, c: number, de: number, u: Unidade): Frase =>
    f`os registros do formato ${x} se concentram ${onde}, onde são ${n(c)} ${u === "linha" ? "das" : "dos"} ${n(de, u === "linha")} ${u === "linha" ? "linhas" : "registros"}.`,
  segredo: (xs: Frase, q: number): Frase =>
    q === 1
      ? f`o campo ${xs} parece guardar um segredo, como senha ou chave de acesso. O valor não é mostrado aqui.`
      : f`os campos ${xs} parecem guardar segredos, como senhas ou chaves de acesso. Os valores não são mostrados aqui.`,

  misto: (c: Parte, ts: [string, number, number | null][]): Frase =>
    f`o campo ${c} muda de tipo: ${ts.map(([t, x], i) => `${i === 0 ? "" : i === ts.length - 1 ? " e " : ", "}${TIPOS_PT[t] ?? t} ${x === 1 ? "uma vez" : `${n(x, true)} vezes`}`).join("")}.`,
  falta: (c: Parte, x: number, de: number, topo: boolean, formato: Parte | null): Frase =>
    formato
      ? f`o campo ${c} falta em ${n(x)} dos ${n(de)} registros do formato ${formato}.`
      : f`o campo ${c} falta em ${n(x)} dos ${n(de)} ${topo ? "registros" : "objetos em que deveria estar"}.`,
  nulo: (c: Parte, x: number, de: number): Frase =>
    f`o campo ${c} é nulo em ${n(x, true)} das ${n(de, true)} vezes em que aparece.`,
  numeroTexto: (xs: Frase, q: number): Frase =>
    q === 1 ? f`o campo ${xs} guarda número como texto.` : f`os campos ${xs} guardam números como texto.`,
  dataFora: (xs: Frase, q: number): Frase =>
    q === 1 ? f`o campo ${xs} guarda data fora do padrão ISO 8601.` : f`os campos ${xs} guardam datas fora do padrão ISO 8601.`,
  eMaisCampos: (x: number): Frase => f`o mesmo acontece em mais ${n(x)} ${x === 1 ? "campo" : "campos"}.`,
  outros: (x: number) => `mais ${n(x)}`,

  separa: (c: Parte, x: number, xs: Frase): Frase => f`o campo ${c} separa os registros em ${n(x)} formatos: ${xs}.`,
  maiores: (xs: Frase, ha: boolean): Frase => (ha ? f`as que mais ocupam espaço são ${xs}.` : f`em ordem de tamanho: ${xs}.`),
  separados: (c: Parte): Frase => f`Separados pelo campo ${c}.`,

  /** Painel da direita e os estados da tela. */
  prova: {
    rotulo: "Prova",
    quebradas: (u: Unidade, x: number): Frase => (u === "linha" ? f`${n(x, true)} ${x === 1 ? "linha quebrada" : "linhas quebradas"}` : f`Onde a leitura parou`),
    quebradasSub: "O trecho marcado é onde a leitura parou de fazer sentido.",
    com: (c: Parte, u: Unidade): Frase => (u === "documento" ? f`Onde está ${c}` : f`Registros com ${c}`),
    sem: (c: Parte, formato: Parte | null): Frase => (formato ? f`Registros do formato ${formato} sem ${c}` : f`Registros sem ${c}`),
    outroTipo: (c: Parte, tipo: string): Frase => f`Onde ${c} não é ${TIPOS_PT[tipo] ?? tipo}`,
    faixa: (u: Unidade, a: number, b: number): Frase => f`${u === "linha" ? "Linhas" : "Registros"} ${fmtPt.format(a)} a ${fmtPt.format(b)}`,
    item: (u: Unidade, x: number): Frase => f`${u === "linha" ? "Linha" : "Registro"} ${fmtPt.format(x)}`,
    registros: (x: number) => (x === 1 ? "1 registro, marcado na coluna à esquerda." : `${fmtPt.format(x)} registros, marcados na coluna à esquerda.`),
    noDocumento: "A primeira vez em que aparece. A parte está acesa na coluna à esquerda.",
    faixaSub: "O trecho aceso na coluna à esquerda.",
    vaziaSub: "A linha vazia, entre as vizinhas.",
    vazia: "linha vazia",
    itens: (x: number) => (x === 1 ? "1 item." : `${fmtPt.format(x)} itens.`),
    valorSo: "Um valor só, sem itens dentro.",
    primeiros: (k: number) => `Aqui estão os ${fmtPt.format(k)} primeiros.`,
    ver: "Ver nos registros",
    verTodos: (x: number) => (x === 1 ? "Ver nos registros" : `Ver os ${fmtPt.format(x)} nos registros`),
    abrir: (x: string) => `Abrir ${x} nos registros`,
    procurando: "Procurando no arquivo…",
    falhou: "Não foi possível montar esta prova.",
  },
  /** Capítulo de um formato. */
  capitulo: {
    voltar: "Relatório",
    manchete: (x: Parte, q: number, mesmos: boolean): Frase =>
      f`${x}: ${n(q)} ${q === 1 ? "registro" : "registros"}${mesmos && q > 1 ? ", todos com os mesmos campos" : ""}`,
    abertura: (x: number, de: number): Frase =>
      x === 1 ? f`É um dos ${n(de)} registros do arquivo.` : f`São ${n(x)} dos ${n(de)} registros do arquivo.`,
    trecho: (onde: Frase, c: number, de: number, u: Unidade): Frase =>
      f`Eles se concentram ${onde}, onde são ${n(c)} ${u === "linha" ? "das" : "dos"} ${n(de, u === "linha")} ${u === "linha" ? "linhas" : "registros"}.`,
    cuidados: (x: number) => (x === 1 ? "Um cuidado antes de usar" : `${n(x).replace(/^./, (c) => c.toUpperCase())} cuidados antes de usar`),
    opcionais: "Nem sempre preenchidos",
    restante: "O restante está regular",
    campos: "Os campos estão regulares",
    numeroTexto: (c: Parte, e: Parte[] | null): Frase =>
      f`o campo ${c} guarda número como texto${e ? f`, de ${e[0]} a ${e[1]}` : ""}. Quem soma ou compara precisa converter antes.`,
    nulo: (c: Parte, x: number, e: Parte[] | null): Frase =>
      f`o campo ${c} é nulo em ${n(x)} ${x === 1 ? "registro" : "registros"}.${e ? f` Nos outros, vai de ${e[0]} a ${e[1]}.` : ""}`,
    soltos: (xs: Frase, q: number): Frase =>
      q === 1 ? f`o campo ${xs} falta ou vem nulo em parte dos registros.` : f`os campos ${xs} faltam ou vêm nulos em parte dos registros.`,
    sempre: (c: Parte, v: Parte): Frase => f`o campo ${c} é sempre ${v}.`,
    numero: (c: Parte, inteiro: boolean, a: Parte, b: Parte): Frase => f`o campo ${c} é sempre ${inteiro ? "um inteiro" : "um número"}, de ${a} a ${b}.`,
    opcoes: (c: Parte, vs: [Parte, number][]): Frase =>
      f`o campo ${c} é ${vs.map(([v, q], i) => f`${i === 0 ? "" : i === vs.length - 1 ? " e " : ", "}${v} em ${n(q)}${i === 0 ? (q === 1 ? " registro" : " registros") : ""}`).flat()}.`,
    textos: (xs: Frase, q: number): Frase => (q === 1 ? f`o campo ${xs} é sempre texto.` : f`os campos ${xs} são sempre texto.`),
    camposMais: (x: number): Frase => f`mais ${n(x)} ${x === 1 ? "campo está" : "campos estão"} só no schema.`,
    registrosDe: (x: Parte): Frase => f`Registros de ${x}`,
    schemaDe: (x: Parte): Frase => f`Schema de ${x}`,
    linguagem: "Linguagem do schema",
    codigo: "Código do schema",
    conferido: (x: number, fogem: number, recusados: number) =>
      `Conferido contra ${x === 1 ? "o registro" : `os ${fmtPt.format(x)} registros`}: ${fogem === 0 ? "nenhum foge" : fogem === 1 ? "1 foge" : `${fmtPt.format(fogem)} fogem`}.` +
      (recusados ? ` ${recusados === 1 ? "1 tem número grande demais" : `${fmtPt.format(recusados)} têm números grandes demais`} para conferir.` : ""),
    copiar: "Copiar schema",
    copiado: "Schema copiado",
    naoCopiou: "Não foi possível copiar",
    lendo: "Lendo os registros deste formato.",
    falhou: "Não foi possível montar o capítulo deste formato.",
  },
  resultado: "O resultado do filtro",
  lendo: "Lendo o arquivo para escrever o relatório.",
  falhou: "Não foi possível montar o relatório deste arquivo.",
  falhouDica: "Os registros continuam disponíveis.",
  denovo: "Tentar de novo",
};

export type TextosRelatorio = typeof relatorioPt;

const fmtEn = new Intl.NumberFormat("en");
const EN = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const porExtensoEn = (x: number) => (x > 10 ? fmtEn.format(x) : EN[x]);
const w = porExtensoEn;
const s = (x: number, um: string, varios = `${um}s`) => `${w(x)} ${x === 1 ? um : varios}`;
const TIPOS_EN: Record<string, string> = {
  numero: "number", texto: "string", booleano: "boolean", objeto: "object", lista: "array",
};
const MOTIVOS_EN: Record<string, string> = {
  virgula_sobrando: "trailing comma",
  falta_virgula: "missing comma",
  falta_valor: "missing value",
  falta_dois_pontos: "missing colon after the key",
  chave_sem_aspas: "unquoted key",
  aspas_simples: "single quotes instead of double quotes",
  valor_invalido: "a value that doesn't exist in JSON",
  numero_invalido: "malformed number",
  texto_sem_fechamento: "string with no closing quote",
  escape_invalido: "invalid escape inside a string",
  controle_em_texto: "control character inside a string",
  conteudo_depois: "extra content after the value",
  utf8_invalido: "text that isn't UTF-8",
  linha_truncada: "cut off before the end",
  aninhamento: "nesting too deep",
  virgula_decimal: "decimal comma instead of a point",
  comentario: "a comment, which JSON doesn't have",
};

export const relatorioEn: TextosRelatorio = {
  fmt: (x) => fmtEn.format(x),
  pct: (x) => (x > 0 && x < 0.01 ? "less than 1%" : `${Math.round(x * 100)}%`),
  e: "and",
  titulos: {
    quebrado: "What's broken",
    vazias: "Empty lines",
    atencao: "What stands out",
    campos: "Field details",
    formatos: "The formats",
    partes: "The parts",
  },

  vazio: (a) => f`${a} is empty`,
  porque: (motivo) => f`The reason: ${motivo}.`,
  vazioAbertura: f`There are no records to read.`,
  documentoQuebra: (a, linha) => f`${a} breaks at line ${fmtEn.format(linha)}`,
  nadaValido: (a) => f`No line in ${a} is valid JSON`,
  mistura: (x) => `mixes ${w(x)} formats`,
  registros: (x) => `has ${s(x, "record")}`,
  objeto: (x) => (x ? `is an object with ${s(x, "part")}` : "is a single JSON value"),
  temQuebradas: (u, x) => (u === "linha" ? f`${s(x, "broken line")}` : f`breaks before the end`),
  tem: "has",
  listaCortada: f`It is a list, read only up to the point where it breaks.`,
  temProblema: (x, par) => f`has ${s(x, "record")} with ${par}`,
  sendoProblema: (x, de, par) => f`${x === de && x > 1 ? "all" : w(x)} with ${par}`,
  lidas: (u, x) =>
    u === "linha"
      ? x === 1 ? f`It is a single line.` : f`It has ${s(x, "line")}, read to the end.`
      : f`It is a list of ${s(x, "record")}.`,
  documentoLido: f`It is a single JSON document, read to the end.`,
  semAchado: "No rule in this report found a problem.",

  umaQuebrada: (linha, motivo) => f`line ${fmtEn.format(linha)} is not valid JSON: ${motivo}.`,
  listaQuebra: (linha, motivo, lidos) =>
    f`the list breaks at line ${fmtEn.format(linha)}: ${motivo}. ${s(lidos, "record was", "records were").replace(/^./, (c) => c.toUpperCase())} read before that.`,
  motivos: (x, ms) => {
    const ini = `${s(x, "line")} ${x === 1 ? "is" : "are"} not valid JSON`;
    if (ms.length === 1) return f`${ini}, all for the same reason: ${relatorioEn.motivo(ms[0][0])}.`;
    if (ms.every((m) => m[1] === 1)) return f`${ini}, each for a different reason.`;
    return f`${ini}. The most common reason, in ${w(ms[0][1])}: ${relatorioEn.motivo(ms[0][0])}.`;
  },
  motivo: (c) => MOTIVOS_EN[c] ?? "invalid JSON",
  umaVazia: (linha) => f`line ${fmtEn.format(linha)} is empty and was skipped.`,
  vazias: (x) => f`${s(x, "line")} are empty and were skipped.`,

  problema: (x, de, par) => (x === de && x > 1 ? f`all ${w(x)} records have ${par}` : f`${s(x, "record has", "records have")} ${par}`),
  naPosicao: (u, x) => (u === "linha" ? `on line ${fmtEn.format(x)}` : `at position ${fmtEn.format(x)}`),
  todosDoFormato: (x) => f`all in the ${x} format`,
  todosCom: (xs) => f`all with ${xs}`,
  concentrados: (x, de) => (x === de ? f`all of them are` : f`${w(x)} of the ${w(de)} ${x === 1 ? "is" : "are"}`),
  nenhum: "None appears",
  entre: (u, a, b) => f`between ${u === "linha" ? "lines" : "records"} ${fmtEn.format(a)} and ${fmtEn.format(b)}`,
  trecho: (x, onde, c, de, u) =>
    f`records in the ${x} format cluster ${onde}, making up ${w(c)} of the ${s(de, u === "linha" ? "line" : "record")}.`,
  segredo: (xs, q) =>
    q === 1
      ? f`the field ${xs} seems to hold a secret, such as a password or access key. Its value is not shown here.`
      : f`the fields ${xs} seem to hold secrets, such as passwords or access keys. Their values are not shown here.`,

  misto: (c, ts) =>
    f`the field ${c} changes type: ${ts.map(([t, x], i) => `${i === 0 ? "" : i === ts.length - 1 ? " and " : ", "}${TIPOS_EN[t] ?? t} ${x === 1 ? "once" : `${w(x)} times`}`).join("")}.`,
  falta: (c, x, de, topo, formato) =>
    formato
      ? f`the field ${c} is missing in ${w(x)} of the ${w(de)} records in the ${formato} format.`
      : f`the field ${c} is missing in ${w(x)} of the ${w(de)} ${topo ? "records" : "objects that should have it"}.`,
  nulo: (c, x, de) => f`the field ${c} is null in ${w(x)} of the ${w(de)} times it appears.`,
  numeroTexto: (xs, q) => (q === 1 ? f`the field ${xs} stores a number as text.` : f`the fields ${xs} store numbers as text.`),
  dataFora: (xs, q) => (q === 1 ? f`the field ${xs} stores dates outside ISO 8601.` : f`the fields ${xs} store dates outside ISO 8601.`),
  eMaisCampos: (x) => f`the same happens in ${s(x, "more field", "more fields")}.`,
  outros: (x) => `${w(x)} more`,

  separa: (c, x, xs) => f`the field ${c} splits the records into ${w(x)} formats: ${xs}.`,
  maiores: (xs, ha) => (ha ? f`the largest are ${xs}.` : f`by size: ${xs}.`),
  separados: (c) => f`Split by the field ${c}.`,

  prova: {
    rotulo: "Evidence",
    quebradas: (u, x) => (u === "linha" ? f`${s(x, "broken line")}` : f`Where reading stopped`),
    quebradasSub: "The marked part is where the text stopped making sense.",
    com: (c, u) => (u === "documento" ? f`Where ${c} is` : f`Records with ${c}`),
    sem: (c, formato) => (formato ? f`Records of format ${formato} without ${c}` : f`Records without ${c}`),
    outroTipo: (c, tipo) => f`Where ${c} is not ${tipo === "objeto" || tipo === "lista" ? "an" : "a"} ${TIPOS_EN[tipo] ?? tipo}`,
    faixa: (u, a, b) => f`${u === "linha" ? "Lines" : "Records"} ${fmtEn.format(a)} to ${fmtEn.format(b)}`,
    item: (u, x) => f`${u === "linha" ? "Line" : "Record"} ${fmtEn.format(x)}`,
    registros: (x) => (x === 1 ? "1 record, marked in the column on the left." : `${fmtEn.format(x)} records, marked in the column on the left.`),
    noDocumento: "The first time it appears. Its part is lit in the column on the left.",
    faixaSub: "The lit stretch in the column on the left.",
    vaziaSub: "The empty line, between its neighbors.",
    vazia: "empty line",
    itens: (x) => (x === 1 ? "1 item." : `${fmtEn.format(x)} items.`),
    valorSo: "A single value, with no items inside.",
    primeiros: (k) => `These are the first ${fmtEn.format(k)}.`,
    ver: "Show in records",
    verTodos: (x) => (x === 1 ? "Show in records" : `Show all ${fmtEn.format(x)} in records`),
    abrir: (x) => `Open ${x} in records`,
    procurando: "Searching the file…",
    falhou: "This evidence could not be built.",
  },
  capitulo: {
    voltar: "Report",
    manchete: (x, q, mesmos) => f`${x}: ${s(q, "record")}${mesmos && q > 1 ? ", all with the same fields" : ""}`,
    abertura: (x, de) => (x === 1 ? f`It is one of the ${w(de)} records in the file.` : f`They are ${w(x)} of the ${w(de)} records in the file.`),
    trecho: (onde, c, de, u) => f`They cluster ${onde}, making up ${w(c)} of the ${s(de, u === "linha" ? "line" : "record")}.`,
    cuidados: (x) => (x === 1 ? "One caution before using it" : `${w(x).replace(/^./, (c) => c.toUpperCase())} cautions before using it`),
    opcionais: "Not always filled in",
    restante: "The rest is regular",
    campos: "The fields are regular",
    numeroTexto: (c, e) => f`the field ${c} stores a number as text${e ? f`, from ${e[0]} to ${e[1]}` : ""}. Convert it before adding or comparing.`,
    nulo: (c, x, e) => f`the field ${c} is null in ${s(x, "record")}.${e ? f` In the others, it goes from ${e[0]} to ${e[1]}.` : ""}`,
    soltos: (xs, q) => (q === 1 ? f`the field ${xs} is missing or null in some records.` : f`the fields ${xs} are missing or null in some records.`),
    sempre: (c, v) => f`the field ${c} is always ${v}.`,
    numero: (c, inteiro, a, b) => f`the field ${c} is always ${inteiro ? "an integer" : "a number"}, from ${a} to ${b}.`,
    opcoes: (c, vs) =>
      f`the field ${c} is ${vs.map(([v, q], i) => f`${i === 0 ? "" : i === vs.length - 1 ? " and " : ", "}${v} in ${i === 0 ? s(q, "record") : w(q)}`).flat()}.`,
    textos: (xs, q) => (q === 1 ? f`the field ${xs} is always a string.` : f`the fields ${xs} are always strings.`),
    camposMais: (x) => f`${s(x, "more field is", "more fields are")} only in the schema.`,
    registrosDe: (x) => f`Records of ${x}`,
    schemaDe: (x) => f`Schema for ${x}`,
    linguagem: "Schema language",
    codigo: "Schema code",
    conferido: (x, fogem, recusados) =>
      `Checked against ${x === 1 ? "the record" : `all ${fmtEn.format(x)} records`}: ${fogem === 0 ? "every one matches" : `${fmtEn.format(fogem)} ${fogem === 1 ? "doesn't" : "don't"} match`}.` +
      (recusados ? ` ${fmtEn.format(recusados)} ${recusados === 1 ? "has a number" : "have numbers"} too large to check.` : ""),
    copiar: "Copy schema",
    copiado: "Schema copied",
    naoCopiou: "Couldn't copy",
    lendo: "Reading the records in this format.",
    falhou: "The chapter for this format could not be built.",
  },
  resultado: "The filter result",
  lendo: "Reading the file to write the report.",
  falhou: "The report for this file could not be built.",
  falhouDica: "The records are still available.",
  denovo: "Try again",
};
