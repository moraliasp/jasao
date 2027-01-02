//! Achados do relatório de abertura: o que está quebrado, o que chama atenção e os formatos.
//!
//! Regras fixas, sem IA. Cada achado é uma contagem exata que dá para refazer no arquivo (os
//! testes refazem), com a linha que serve de prova. A frase em si é da interface
//! (`app/src/relatorio.ts`); daqui saem só números, caminhos e valores curtos.
//!
//! O que a inferência já sabe (tipos, presença, avisos, formatos) é reaproveitado. O resto sai de
//! uma varredura a mais, em paralelo e cancelável. Memória fixa por bloco: até `MAX_COLUNAS`
//! campos, `MAX_VALORES` valores por campo e `BALDES` trechos. Campo com aviso de segredo nunca é
//! lido: nenhum valor dele sai daqui.

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

use memchr::memchr_iter;
use rayon::prelude::*;
use serde::Serialize;

use crate::busca::fatiar;
use crate::erros::{self, Motivo};
use crate::estrutura::{
    Aviso, Caminho, Entrada, Ev, Inferencia, Leitor, Relacao, Seg, Tipo, registros_json_unico,
};
use crate::linhas::BOM;
use crate::regua;

/// Campos de valor simples acompanhados na varredura (ver `escolher_colunas`).
pub const MAX_COLUNAS: usize = 64;
/// Campo com mais valores distintos que isto é texto livre ou identificador: sai da conta.
pub const MAX_VALORES: usize = 64;
/// Valor maior que isto tira o campo da conta (texto livre).
const MAX_VALOR: usize = 120;
/// Trechos iguais em que o arquivo é dividido para achar concentração.
const BALDES: usize = 128;
/// Linhas quebradas guardadas com posição e motivo; a contagem por motivo segue até o fim.
pub const MAX_QUEBRADAS: usize = 50;
const MAX_PROBLEMAS: usize = 5;
const MAX_JUNTOS: usize = 3;
const MAX_TRECHOS: usize = 2;
const MAX_LISTA: usize = 3;
const MAX_FORMATOS: usize = 8;
const MAX_PARTES: usize = 12;
const BLOCO: usize = 1 << 20;
/// Abaixo disto não se fala em concentração nem em "quase sempre".
const MIN_REGISTROS: u64 = 50;
/// Razão de verossimilhança mínima para chamar um trecho de concentração. São ~8 mil janelas
/// por valor; com 15, arquivo embaralhado não gera achado (ver o teste de ruído).
const LLR_MIN: f64 = 15.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Relatorio {
    /// `linha` (JSON Lines), `registro` (lista num JSON único) ou `documento` (objeto ou valor
    /// único, ou JSON único que não fecha). É a unidade de `Faixa`.
    pub unidade: &'static str,
    /// Linhas do arquivo, ou elementos da lista.
    pub total: u64,
    pub registros: u64,
    pub quebradas: Quebradas,
    pub vazias: u64,
    pub primeira_vazia: Option<u64>,
    /// Campo que separa os formatos, se houver.
    pub campo_formato: Option<String>,
    /// Posição dele em `Resumo::caminhos`.
    pub indice_formato: Option<usize>,
    pub formatos: Vec<Formato>,
    pub formatos_mais: usize,
    pub problemas: Vec<Problema>,
    pub trechos: Vec<Trecho>,
    pub segredos: Lista<Campo>,
    pub tipos_mistos: Lista<Misto>,
    pub numeros_como_texto: Lista<Campo>,
    pub datas_fora_iso: Lista<Campo>,
    /// Campo que falta em até 5% dos registros.
    pub quase_sempre: Lista<Quase>,
    /// Campo nulo em até 20% das vezes.
    pub nulos: Lista<Nulo>,
    /// JSON único com objeto no topo: quanto cada parte ocupa, da maior para a menor.
    pub partes: Vec<Parte>,
    pub partes_mais: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Lista<T> {
    pub itens: Vec<T>,
    pub mais: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Quebradas {
    pub n: u64,
    /// As primeiras `MAX_QUEBRADAS`, em ordem.
    pub linhas: Vec<Quebrada>,
    /// Motivo → quantas, da mais comum para a menos.
    pub motivos: Vec<(&'static str, u64)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Quebrada {
    /// Base 0.
    pub linha: u64,
    /// Byte do erro dentro da linha.
    pub coluna: u64,
    /// `Motivo::codigo`, ou `virgula_decimal` e `comentario`, que a interface explica melhor.
    pub motivo: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Formato {
    pub valor: String,
    pub registros: u64,
    pub linha: Option<u64>,
}

/// Registros em que um campo diz que algo deu errado.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Problema {
    pub caminho: String,
    pub indice: usize,
    /// JSON cru (texto com aspas).
    pub valor: String,
    pub n: u64,
    pub linha: u64,
    /// Formato, se todos forem do mesmo.
    pub formato: Option<String>,
    /// Valores que todos eles têm e que são minoria fora deles.
    pub juntos: Vec<Junto>,
    /// Maior trecho sem nenhum, se for grande demais para ser acaso.
    pub sem: Option<Faixa>,
    pub trecho: Option<Concentracao>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Junto {
    pub caminho: String,
    pub indice: usize,
    pub valor: String,
}

/// Base 0, as duas pontas incluídas, na `unidade` do relatório.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Faixa {
    pub ini: u64,
    pub fim: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Concentracao {
    pub faixa: Faixa,
    /// Quantos na faixa, e quantos no arquivo todo.
    pub n: u64,
    pub de: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Trecho {
    pub formato: String,
    #[serde(flatten)]
    pub onde: Concentracao,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Campo {
    pub caminho: String,
    pub indice: usize,
    pub n: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Misto {
    pub caminho: String,
    pub indice: usize,
    /// (tipo, quantos, 1ª linha), do mais comum para o menos.
    pub tipos: Vec<(&'static str, u64, Option<u64>)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Quase {
    pub caminho: String,
    pub indice: usize,
    pub formato: Option<String>,
    /// `de` são registros (campo do topo), não objetos mais fundo.
    pub topo: bool,
    pub falta: u64,
    pub de: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Nulo {
    pub caminho: String,
    pub indice: usize,
    pub n: u64,
    pub de: u64,
    pub linha: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Parte {
    pub chave: String,
    pub bytes: u64,
    pub de: u64,
}

/// Relatório de `dados`, de onde `inf` veio. `None` se `cancelar` ligou no meio ou se a inferência
/// parou antes do fim: frase sobre o arquivo inteiro não sai de leitura parcial.
pub fn gerar(dados: &[u8], inf: &Inferencia, cancelar: &AtomicBool) -> Option<Relatorio> {
    // Lista num JSON único que quebra também para antes do fim, mas aí a quebra é o achado.
    if inf.cancelado || (inf.entrada == Entrada::Jsonl && inf.varridas < inf.total) {
        return None;
    }
    let r = &inf.resumo;
    let caminhos = r.caminhos();
    let ds = r.discriminadores();
    let forma = regua::escolher(&ds);
    let lista = inf.entrada == Entrada::JsonUnico;
    let total = if lista { r.registros() } else { inf.total };
    if !lista && json_partido(dados, r.registros(), total) {
        return Some(Relatorio::documento_quebrado(quebra_json_unico(dados, 0)));
    }
    let mapa = Mapa::novo(&caminhos, forma.map(|d| &*d.cru), total);
    let acum = varrer(dados, inf, &mapa, cancelar);
    if cancelar.load(Relaxed) {
        return None;
    }

    let mut quebradas = acum.quebradas.clone();
    quebradas.n = r.invalidas.n;
    if lista && r.invalidas.n > 0 {
        quebradas = quebra_json_unico(dados, r.invalidas.primeira().unwrap_or(0));
    }
    quebradas
        .motivos
        .sort_by_key(|m| (std::cmp::Reverse(m.1), m.0));

    let mut vs: Vec<_> = forma
        .map(|d| d.variantes.iter().collect())
        .unwrap_or_default();
    vs.sort_by_key(|v: &&crate::estrutura::VarianteDiscriminada| {
        (std::cmp::Reverse(v.registros.n), v.registros.primeira())
    });
    let formatos = vs
        .iter()
        .take(MAX_FORMATOS)
        .map(|v| Formato {
            valor: cortar(&v.valor),
            registros: v.registros.n,
            linha: v.registros.primeira(),
        })
        .collect();

    let (partes, partes_mais) = if lista && r.invalidas.n == 0 {
        partes(dados)
    } else {
        (Vec::new(), 0)
    };

    Some(Relatorio {
        unidade: match (lista, primeiro_byte(dados)) {
            (false, _) => "linha",
            (true, Some(b'[')) => "registro",
            (true, _) => "documento",
        },
        total,
        registros: r.registros(),
        quebradas,
        vazias: r.vazias,
        primeira_vazia: acum.primeira_vazia,
        campo_formato: forma.map(|d| cortar(&d.campo)),
        indice_formato: forma.and_then(|d| {
            let topo = |c: &Caminho| matches!(&c.segs[..], [Seg::Campo(k)] if *k == d.cru);
            caminhos.iter().position(topo)
        }),
        formatos,
        formatos_mais: vs.len().saturating_sub(MAX_FORMATOS),
        problemas: problemas(&acum, &mapa, &caminhos),
        trechos: trechos(&acum, total),
        segredos: com_aviso(&caminhos, Aviso::Segredo),
        tipos_mistos: mistos(&caminhos, r.registros()),
        numeros_como_texto: com_aviso(&caminhos, Aviso::NumeroComoTexto),
        datas_fora_iso: com_aviso(&caminhos, Aviso::DataForaIso),
        quase_sempre: quase_sempre(&caminhos, &vs),
        nulos: nulos(&caminhos),
        partes,
        partes_mais,
    })
}

impl Relatorio {
    fn documento_quebrado(quebradas: Quebradas) -> Self {
        Relatorio {
            unidade: "documento",
            total: 1,
            registros: 0,
            quebradas,
            vazias: 0,
            primeira_vazia: None,
            campo_formato: None,
            indice_formato: None,
            formatos: Vec::new(),
            formatos_mais: 0,
            problemas: Vec::new(),
            trechos: Vec::new(),
            segredos: lista(Vec::new()),
            tipos_mistos: lista(Vec::new()),
            numeros_como_texto: lista(Vec::new()),
            datas_fora_iso: lista(Vec::new()),
            quase_sempre: lista(Vec::new()),
            nulos: lista(Vec::new()),
            partes: Vec::new(),
            partes_mais: 0,
        }
    }
}

fn sem_bom(dados: &[u8]) -> &[u8] {
    dados.strip_prefix(BOM).unwrap_or(dados)
}

fn primeiro_byte(dados: &[u8]) -> Option<u8> {
    let mut bs = sem_bom(dados).iter().copied();
    bs.find(|c| !c.is_ascii_whitespace())
}

/// JSON único identado que não fecha. Lido linha a linha, cada linha dele é uma quebra, e dizer
/// "quatro linhas quebradas" esconderia a única que importa. O sinal: a 1ª linha só abre um
/// objeto ou uma lista, e menos da metade das linhas é JSON sozinha.
fn json_partido(dados: &[u8], registros: u64, total: u64) -> bool {
    let corpo = sem_bom(dados);
    let Some(ini) = corpo.iter().position(|c| !c.is_ascii_whitespace()) else {
        return false;
    };
    let linha = corpo[ini..]
        .split(|&c| c == b'\n')
        .next()
        .unwrap_or_default();
    total > 1
        && registros * 2 < total
        && matches!(corpo[ini], b'{' | b'[')
        && matches!(
            erros::validar_linha(linha, &mut Vec::new()),
            Err((_, Motivo::Truncada))
        )
}

// ---- campos acompanhados ----

/// Árvore dos campos que interessam, para achá-los num registro sem montar caminho.
struct Mapa {
    nos: Vec<NoMapa>,
    /// Coluna → índice em `Resumo::caminhos()`.
    colunas: Vec<usize>,
    chaves: Vec<Box<[u8]>>,
    /// Coluna do campo que separa os formatos.
    forma: Option<usize>,
    total: u64,
}

#[derive(Default)]
struct NoMapa {
    filhos: HashMap<Box<[u8]>, usize>,
    coluna: Option<usize>,
}

impl Mapa {
    fn novo(caminhos: &[Caminho], forma: Option<&[u8]>, total: u64) -> Self {
        let mut m = Mapa {
            nos: vec![NoMapa::default()],
            colunas: Vec::new(),
            chaves: Vec::new(),
            forma: None,
            total,
        };
        for (i, segs) in escolher_colunas(caminhos, forma) {
            let eh_forma = segs.len() == 1 && forma == Some(segs[0]);
            let mut no = 0;
            for s in &segs {
                no = match m.nos[no].filhos.get(*s) {
                    Some(&f) => f,
                    None => {
                        m.nos.push(NoMapa::default());
                        let f = m.nos.len() - 1;
                        m.nos[no].filhos.insert((*s).into(), f);
                        f
                    }
                };
            }
            m.nos[no].coluna = Some(m.colunas.len());
            if eh_forma {
                m.forma = Some(m.colunas.len());
            }
            m.colunas.push(i);
            m.chaves.push(segs[segs.len() - 1].into());
        }
        m
    }

    fn balde(&self, linha: u64) -> usize {
        let b = u128::from(linha) * BALDES as u128 / u128::from(self.total.max(1));
        (b as usize).min(BALDES - 1)
    }
}

/// Campos de valor simples, fora de lista e sem aviso de segredo, na ordem do arquivo. Se passam
/// do teto, texto, booleano e status vêm antes de número (é onde um problema aparece) e, entre
/// eles, ficam os presentes em mais registros: um registro avulso cheio de campos não toma o
/// lugar dos que se repetem. O campo do formato entra sempre, porque os achados dependem dele.
fn escolher_colunas<'a>(
    caminhos: &'a [Caminho],
    forma: Option<&[u8]>,
) -> Vec<(usize, Vec<&'a [u8]>)> {
    let simples = [Tipo::Texto, Tipo::Booleano, Tipo::Inteiro];
    let mut cs: Vec<(usize, Vec<&[u8]>)> = caminhos
        .iter()
        .enumerate()
        .filter(|(_, c)| {
            !c.segs.is_empty()
                && !c.avisos.contains(&Aviso::Segredo)
                && simples.iter().any(|&t| c.tipos[t as usize].n > 0)
        })
        .filter_map(|(i, c)| {
            let segs = c.segs.iter().map(|s| match s {
                Seg::Campo(k) => Some(&**k),
                _ => None,
            });
            Some((i, segs.collect::<Option<Vec<_>>>()?))
        })
        .collect();
    cs.sort_by_key(|(i, segs)| {
        let eh_forma = segs.len() == 1 && forma == Some(segs[0]);
        let c = &caminhos[*i];
        let conta = [Tipo::Texto, Tipo::Booleano]
            .iter()
            .any(|&t| c.tipos[t as usize].n > 0)
            || campo_de_status(&normalizar(segs[segs.len() - 1]));
        (!eh_forma, !conta, std::cmp::Reverse(c.presenca), *i)
    });
    cs.truncate(MAX_COLUNAS);
    cs.sort_by_key(|c| c.0);
    cs
}

/// Primeira linha do balde `b`.
fn inicio(b: usize, total: u64) -> u64 {
    (b as u128 * u128::from(total)).div_ceil(BALDES as u128) as u64
}

// ---- varredura ----

/// Token cru: texto com aspas, `true`, `501`. O 1º byte já separa os tipos.
type Valor = Box<[u8]>;
type Baldes = Box<[u32; BALDES]>;

#[derive(Default)]
struct Coluna {
    valores: HashMap<Valor, u64>,
    /// Passou de `MAX_VALORES` ou de `MAX_VALOR`: fora da conta.
    livre: bool,
}

/// Um valor visto em todos, ou mais de um.
#[derive(Clone, Default)]
struct Comum {
    n: u64,
    valor: Option<Valor>,
    varios: bool,
}

struct Ocorrencias {
    n: u64,
    primeira: u64,
    ultima: u64,
    /// Maior vão entre duas ocorrências: (linha de antes, linha de depois).
    vao: (u64, u64),
    baldes: Baldes,
    comuns: Vec<Comum>,
}

struct Acum {
    linhas: u64,
    colunas: Vec<Coluna>,
    formatos: BTreeMap<Valor, Baldes>,
    problemas: BTreeMap<(usize, Valor), Ocorrencias>,
    quebradas: Quebradas,
    primeira_vazia: Option<u64>,
}

/// Memória reaproveitada entre registros de um bloco.
#[derive(Default)]
struct Rascunho {
    leitor: Leitor,
    evs: Vec<Ev>,
    pilha: Vec<Option<usize>>,
    /// Coluna → valor neste registro (chave repetida: vale a última).
    vistos: Vec<Option<(usize, usize)>>,
    validador: Vec<u8>,
}

fn varrer(dados: &[u8], inf: &Inferencia, mapa: &Mapa, cancelar: &AtomicBool) -> Acum {
    match inf.entrada {
        Entrada::Jsonl => {
            let base = if dados.starts_with(BOM) { BOM.len() } else { 0 };
            let blocos = fatiar(dados, base, BLOCO);
            let quebras: Vec<u64> = blocos
                .par_iter()
                .map(|r| memchr_iter(b'\n', &dados[r.clone()]).count() as u64)
                .collect();
            let linha0: Vec<u64> = quebras
                .iter()
                .scan(0, |n, q| {
                    let antes = *n;
                    *n += q;
                    Some(antes)
                })
                .collect();
            blocos
                .par_iter()
                .zip(&linha0)
                .fold(
                    || (Acum::novo(mapa), Rascunho::default()),
                    |(mut a, mut ra), (r, &l0)| {
                        if !cancelar.load(Relaxed) {
                            let b = &dados[r.clone()];
                            let corpo = b.strip_suffix(b"\n").unwrap_or(b);
                            for (j, l) in corpo.split(|&c| c == b'\n').enumerate() {
                                a.registro(l, l0 + j as u64, mapa, &mut ra);
                            }
                        }
                        (a, ra)
                    },
                )
                .map(|(a, _)| a)
                .reduce(
                    || Acum::novo(mapa),
                    |mut a, b| {
                        a.combinar(b);
                        a
                    },
                )
        }
        Entrada::JsonUnico => {
            let (mut a, mut ra, mut i) = (Acum::novo(mapa), Rascunho::default(), 0);
            // Objeto no topo é um registro só: não há o que contar entre registros.
            if mapa.total > 1 {
                registros_json_unico(dados, cancelar, |_, b| {
                    a.registro(b, i, mapa, &mut ra);
                    i += 1;
                    true
                });
            }
            a
        }
    }
}

impl Acum {
    fn novo(mapa: &Mapa) -> Self {
        Acum {
            linhas: 0,
            colunas: mapa.colunas.iter().map(|_| Coluna::default()).collect(),
            formatos: BTreeMap::new(),
            problemas: BTreeMap::new(),
            quebradas: Quebradas::default(),
            primeira_vazia: None,
        }
    }

    fn registro(&mut self, b: &[u8], linha: u64, mapa: &Mapa, ra: &mut Rascunho) {
        self.linhas += 1;
        ra.evs.clear();
        ra.leitor.p = 0;
        if !(ra.leitor.valor(b, &mut ra.evs) && ra.leitor.resto_vazio(b)) {
            let (coluna, motivo) = match erros::validar_linha(b, &mut ra.validador) {
                Err((p, m)) => (p as u64, motivo(b, p, m)),
                Ok(false) => {
                    self.primeira_vazia.get_or_insert(linha);
                    return;
                }
                // JSON válido, mas fundo demais para a estrutura.
                Ok(true) => (0, "aninhamento"),
            };
            self.quebradas.ver(Quebrada {
                linha,
                coluna,
                motivo,
            });
            return;
        }
        ra.vistos.clear();
        ra.vistos.resize(mapa.colunas.len(), None);
        ra.pilha.clear();
        let mut no = Some(0);
        for ev in &ra.evs {
            match *ev {
                Ev::Obj => ra.pilha.push(no),
                Ev::Lista => {
                    ra.pilha.push(None);
                    no = None;
                }
                Ev::FimObj | Ev::FimLista => {
                    ra.pilha.pop();
                    no = None;
                }
                Ev::Chave(a, z) => {
                    let pai = ra.pilha.last().copied().flatten();
                    no = pai.and_then(|p| mapa.nos[p].filhos.get(&b[a..z]).copied());
                }
                Ev::Texto(a, z) => {
                    if let Some(c) = no.and_then(|n| mapa.nos[n].coluna) {
                        ra.vistos[c] = Some((a - 1, z + 1));
                    }
                }
                Ev::Escalar(t, a, z) => {
                    if let Some(c) = no.and_then(|n| mapa.nos[n].coluna) {
                        ra.vistos[c] = (t != Tipo::Nulo).then_some((a, z));
                    }
                }
            }
        }
        for c in 0..ra.vistos.len() {
            let Some((a, z)) = ra.vistos[c] else { continue };
            let v = &b[a..z];
            if !self.colunas[c].ver(v, 1) {
                continue;
            }
            if mapa.forma == Some(c) {
                somar_balde(&mut self.formatos, v, mapa.balde(linha));
            }
            if problema(&mapa.chaves[c], v) {
                let o = self
                    .problemas
                    .entry((c, v.into()))
                    .or_insert_with(|| Ocorrencias::nova(linha, mapa.colunas.len()));
                o.ver(linha, mapa.balde(linha));
                for (comum, visto) in o.comuns.iter_mut().zip(&ra.vistos) {
                    if let Some((a, z)) = *visto {
                        comum.ver(&b[a..z], 1);
                    }
                }
            }
        }
    }

    /// `o` vem depois de `self` no arquivo.
    fn combinar(&mut self, o: Acum) {
        self.linhas += o.linhas;
        self.primeira_vazia = self.primeira_vazia.or(o.primeira_vazia);
        for (c, oc) in self.colunas.iter_mut().zip(o.colunas) {
            if oc.livre {
                c.soltar();
            }
            for (v, n) in oc.valores {
                if !c.ver(&v, n) {
                    break;
                }
            }
        }
        for (v, b) in o.formatos {
            let meu = self
                .formatos
                .entry(v)
                .or_insert_with(|| Box::new([0; BALDES]));
            meu.iter_mut().zip(b.iter()).for_each(|(a, b)| *a += b);
        }
        for (k, p) in o.problemas {
            match self.problemas.get_mut(&k) {
                Some(meu) => meu.combinar(p),
                None => {
                    self.problemas.insert(k, p);
                }
            }
        }
        for (m, n) in o.quebradas.motivos {
            self.quebradas.contar(m, n);
        }
        let cabem = MAX_QUEBRADAS - self.quebradas.linhas.len();
        self.quebradas
            .linhas
            .extend(o.quebradas.linhas.into_iter().take(cabem));
    }
}

fn somar_balde(m: &mut BTreeMap<Valor, Baldes>, v: &[u8], balde: usize) {
    if let Some(b) = m.get_mut(v) {
        b[balde] += 1;
    } else {
        let mut b: Baldes = Box::new([0; BALDES]);
        b[balde] = 1;
        m.insert(v.into(), b);
    }
}

impl Coluna {
    /// `false` se a coluna está (ou acabou de ficar) fora da conta.
    fn ver(&mut self, v: &[u8], n: u64) -> bool {
        if self.livre {
            return false;
        }
        if let Some(c) = self.valores.get_mut(v) {
            *c += n;
            return true;
        }
        if v.len() > MAX_VALOR || self.valores.len() == MAX_VALORES {
            self.soltar();
            return false;
        }
        self.valores.insert(v.into(), n);
        true
    }

    fn soltar(&mut self) {
        self.livre = true;
        self.valores = HashMap::new();
    }
}

impl Comum {
    fn ver(&mut self, v: &[u8], n: u64) {
        self.n += n;
        match &self.valor {
            None if !self.varios => self.valor = Some(v.into()),
            Some(meu) if **meu != *v => {
                self.varios = true;
                self.valor = None;
            }
            _ => {}
        }
    }
}

impl Ocorrencias {
    fn nova(linha: u64, colunas: usize) -> Self {
        Ocorrencias {
            n: 0,
            primeira: linha,
            ultima: linha,
            vao: (linha, linha),
            baldes: Box::new([0; BALDES]),
            comuns: vec![Comum::default(); colunas],
        }
    }

    fn ver(&mut self, linha: u64, balde: usize) {
        self.n += 1;
        self.baldes[balde] += 1;
        self.pular(self.ultima, linha);
        self.ultima = linha;
    }

    fn pular(&mut self, a: u64, z: u64) {
        if z - a > self.vao.1 - self.vao.0 {
            self.vao = (a, z);
        }
    }

    fn combinar(&mut self, o: Ocorrencias) {
        self.n += o.n;
        self.pular(self.ultima, o.primeira);
        self.pular(o.vao.0, o.vao.1);
        self.ultima = o.ultima;
        self.baldes
            .iter_mut()
            .zip(o.baldes.iter())
            .for_each(|(a, b)| *a += b);
        for (c, oc) in self.comuns.iter_mut().zip(o.comuns) {
            if oc.varios {
                c.varios = true;
                c.valor = None;
                c.n += oc.n;
            } else if let Some(v) = oc.valor {
                c.ver(&v, oc.n);
            }
        }
    }
}

impl Quebradas {
    fn ver(&mut self, q: Quebrada) {
        self.contar(q.motivo, 1);
        if self.linhas.len() < MAX_QUEBRADAS {
            self.linhas.push(q);
        }
    }

    fn contar(&mut self, motivo: &'static str, n: u64) {
        match self.motivos.iter_mut().find(|m| m.0 == motivo) {
            Some(m) => m.1 += n,
            None => self.motivos.push((motivo, n)),
        }
    }
}

// ---- regras ----

/// `Status-Code`, `status_code` e `statusCode` são o mesmo nome.
fn normalizar(chave: &[u8]) -> String {
    String::from_utf8_lossy(chave)
        .chars()
        .filter(|c| !matches!(c, '_' | '-' | ' '))
        .flat_map(char::to_lowercase)
        .collect()
}

fn campo_de_status(k: &str) -> bool {
    matches!(
        k,
        "status" | "statuscode" | "httpstatus" | "httpstatuscode" | "responsestatus"
    )
}

/// O campo `chave` com o valor cru `v` diz que algo deu errado? Lista fechada, em português e
/// inglês: melhor perder um caso do que acusar um registro bom. `code`/`codigo` ficam de fora
/// (501 pode ser código de produto); 5xx só vale em campo de status.
fn problema(chave: &[u8], v: &[u8]) -> bool {
    let k = normalizar(chave);
    match v {
        b"false" => matches!(
            &*k,
            "ok" | "success" | "successful" | "succeeded" | "sucesso" | "valid" | "valido"
        ),
        b"true" => matches!(
            &*k,
            "error" | "erro" | "iserror" | "haserror" | "failed" | "falhou" | "falha"
        ),
        [b'5', b'0'..=b'9', b'0'..=b'9'] => campo_de_status(&k),
        [b'"', meio @ .., b'"'] => {
            let Ok(t) = std::str::from_utf8(meio) else {
                return false;
            };
            matches!(
                &*t.to_lowercase(),
                "error"
                    | "erro"
                    | "err"
                    | "fail"
                    | "failed"
                    | "failure"
                    | "falha"
                    | "falhou"
                    | "fatal"
                    | "critical"
                    | "critico"
                    | "crítico"
                    | "panic"
                    | "exception"
                    | "timeout"
                    | "rejected"
                    | "rejeitado"
                    | "rejeitada"
                    | "recusado"
                    | "recusada"
                    | "denied"
                    | "negado"
                    | "negada"
            )
        }
        _ => false,
    }
}

fn problemas(a: &Acum, mapa: &Mapa, caminhos: &[Caminho]) -> Vec<Problema> {
    let mut ps: Vec<(&(usize, Valor), &Ocorrencias)> = a
        .problemas
        .iter()
        .filter(|((c, _), _)| !a.colunas[*c].livre)
        .collect();
    ps.sort_by_key(|((c, v), o)| (std::cmp::Reverse(o.n), *c, v.clone()));
    let mut aceitos: Vec<(&(usize, Valor), &Ocorrencias)> = Vec::new();
    for (k, o) in ps {
        // Os mesmos registros ditos por outro campo (`nivel: "erro"` e `ok: false`).
        let repetido = aceitos.iter().any(|(_, p)| {
            p.n == o.n && p.comuns[k.0].n == p.n && p.comuns[k.0].valor.as_ref() == Some(&k.1)
        });
        if !repetido && aceitos.len() < MAX_PROBLEMAS {
            aceitos.push((k, o));
        }
    }
    aceitos
        .into_iter()
        .map(|((c, v), o)| {
            let formato = mapa
                .forma
                .filter(|f| f != c && o.comuns[*f].n == o.n)
                .and_then(|f| o.comuns[f].valor.as_deref())
                .map(sem_aspas);
            let trecho = (o.n < a.linhas)
                .then(|| concentrar(&o.baldes, o.n, mapa.total))
                .flatten();
            Problema {
                caminho: cortar(&caminhos[mapa.colunas[*c]].caminho),
                indice: mapa.colunas[*c],
                valor: lossy(v),
                n: o.n,
                linha: o.primeira,
                formato,
                juntos: juntos(a, mapa, caminhos, *c, o),
                sem: vao(o, mapa.total),
                trecho,
            }
        })
        .collect()
}

fn juntos(a: &Acum, mapa: &Mapa, caminhos: &[Caminho], c: usize, o: &Ocorrencias) -> Vec<Junto> {
    // Com poucos registros, coincidir não diz nada.
    if o.n < 5 {
        return Vec::new();
    }
    let mut js: Vec<(f64, usize, &Valor)> = (0..mapa.colunas.len())
        .filter(|&d| d != c && Some(d) != mapa.forma && !a.colunas[d].livre)
        .filter_map(|d| {
            let comum = &o.comuns[d];
            let v = comum.valor.as_ref().filter(|_| comum.n == o.n)?;
            let com_valor = a.colunas[d].valores.get(v).copied().unwrap_or(0);
            let presentes: u64 = a.colunas[d].valores.values().sum();
            let fora = presentes - o.n;
            let parte = if fora == 0 {
                0.0
            } else {
                (com_valor - o.n) as f64 / fora as f64
            };
            (parte < 0.5).then_some((parte, d, v))
        })
        .collect();
    js.sort_by(|x, y| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1)));
    js.truncate(MAX_JUNTOS);
    js.sort_by_key(|j| j.1);
    js.into_iter()
        .map(|(_, d, v)| Junto {
            caminho: cortar(&caminhos[mapa.colunas[d]].caminho),
            indice: mapa.colunas[d],
            valor: lossy(v),
        })
        .collect()
}

/// Maior trecho sem ocorrência. Entre `n` ocorrências ao acaso, a chance de algum vão esperar `e`
/// ou mais é de até (n + 1)·exp(−e): só entra com menos de uma em mil.
fn vao(o: &Ocorrencias, total: u64) -> Option<Faixa> {
    let mut vaos = vec![];
    if o.vao.1 > o.vao.0 + 1 {
        vaos.push((o.vao.0 + 1, o.vao.1 - 1));
    }
    if o.primeira > 0 {
        vaos.push((0, o.primeira - 1));
    }
    if o.ultima + 1 < total {
        vaos.push((o.ultima + 1, total - 1));
    }
    let (ini, fim) = vaos
        .into_iter()
        .max_by_key(|v| (v.1 - v.0, std::cmp::Reverse(v.0)))?;
    let esperados = (fim - ini + 1) as f64 * o.n as f64 / total as f64;
    (esperados > ((o.n + 1) as f64).ln() + 1000f64.ln()).then_some(Faixa { ini, fim })
}

/// O trecho contíguo em que `n` ocorrências mais se concentram (varredura de Kulldorff sobre os
/// baldes), se for até metade do arquivo, pelo menos duas vezes mais denso que o resto e forte
/// demais para ser acaso.
fn concentrar(baldes: &[u32; BALDES], n: u64, total: u64) -> Option<Concentracao> {
    if total < MIN_REGISTROS || n < 10 {
        return None;
    }
    let mut melhor: Option<(f64, usize, usize, u64)> = None;
    for i in 0..BALDES {
        let mut c = 0u64;
        for (j, &x) in baldes.iter().enumerate().skip(i) {
            c += u64::from(x);
            let linhas = inicio(j + 1, total) - inicio(i, total);
            if linhas * 2 > total {
                break;
            }
            if c < 10 || linhas == 0 {
                continue;
            }
            let e = n as f64 * linhas as f64 / total as f64;
            let (c_, n_) = (c as f64, n as f64);
            let dentro = c_ / linhas as f64;
            let fora = (n_ - c_) / (total - linhas) as f64;
            if dentro < 2.0 * fora {
                continue;
            }
            let resto = if c == n {
                0.0
            } else {
                (n_ - c_) * ((n_ - c_) / (n_ - e)).ln()
            };
            let llr = c_ * (c_ / e).ln() + resto;
            if llr >= LLR_MIN && melhor.is_none_or(|m| llr > m.0) {
                melhor = Some((llr, i, j, c));
            }
        }
    }
    melhor.map(|(_, i, j, c)| Concentracao {
        faixa: Faixa {
            ini: inicio(i, total),
            fim: inicio(j + 1, total) - 1,
        },
        n: c,
        de: n,
    })
}

/// Trechos dominados por um formato que, no resto do arquivo, é bem mais raro.
fn trechos(a: &Acum, total: u64) -> Vec<Trecho> {
    let mut ts: Vec<Trecho> = a
        .formatos
        .iter()
        .filter_map(|(v, b)| {
            let n = b.iter().map(|&x| u64::from(x)).sum();
            let onde = concentrar(b, n, total)?;
            let linhas = onde.faixa.fim - onde.faixa.ini + 1;
            (onde.n * 2 >= linhas).then(|| Trecho {
                formato: sem_aspas(v),
                onde,
            })
        })
        .collect();
    ts.sort_by(|x, y| (y.onde.n, &x.formato).cmp(&(x.onde.n, &y.formato)));
    ts.truncate(MAX_TRECHOS);
    ts.sort_by_key(|t| t.onde.faixa.ini);
    ts
}

fn lista<T>(mut itens: Vec<T>) -> Lista<T> {
    let mais = itens.len().saturating_sub(MAX_LISTA);
    itens.truncate(MAX_LISTA);
    Lista { itens, mais }
}

pub(crate) fn com_aviso(caminhos: &[Caminho], aviso: Aviso) -> Lista<Campo> {
    lista(
        caminhos
            .iter()
            .enumerate()
            .filter(|(_, c)| c.avisos.contains(&aviso))
            .map(|(indice, c)| Campo {
                caminho: cortar(&c.caminho),
                indice,
                n: c.presenca,
            })
            .collect(),
    )
}

/// Caminhos com mais de um tipo, fora nulo; inteiro e decimal são o mesmo. Primeiro os que têm a
/// minoria menor: um texto entre mil números é mais suspeito que metade e metade. Em arquivo com
/// muitos registros, campo visto menos de 10 vezes não conta (é registro avulso).
/// Para quem lê, inteiro e decimal são o mesmo tipo.
pub(crate) fn nome_tipo(t: Tipo) -> &'static str {
    match t {
        Tipo::Inteiro | Tipo::Decimal => "numero",
        t => t.nome(),
    }
}

pub(crate) fn mistos(caminhos: &[Caminho], registros: u64) -> Lista<Misto> {
    let mut ms: Vec<(f64, Misto)> = caminhos
        .iter()
        .enumerate()
        .filter_map(|(indice, c)| {
            let mut tipos: Vec<(&'static str, u64, Option<u64>)> = Vec::new();
            for t in Tipo::TODOS {
                let ct = &c.tipos[t as usize];
                if ct.n == 0 || t == Tipo::Nulo {
                    continue;
                }
                let nome = nome_tipo(t);
                match tipos.iter_mut().find(|x| x.0 == nome) {
                    Some(x) => {
                        x.1 += ct.n;
                        x.2 = x.2.min(ct.primeira());
                    }
                    None => tipos.push((nome, ct.n, ct.primeira())),
                }
            }
            let soma: u64 = tipos.iter().map(|t| t.1).sum();
            if tipos.len() < 2 || (registros >= MIN_REGISTROS && soma < 10) {
                return None;
            }
            tipos.sort_by_key(|t| std::cmp::Reverse(t.1));
            let minoria = (soma - tipos[0].1) as f64 / soma as f64;
            Some((
                minoria,
                Misto {
                    caminho: cortar(&c.caminho),
                    indice,
                    tipos,
                },
            ))
        })
        .collect();
    ms.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.indice.cmp(&b.1.indice)));
    lista(ms.into_iter().map(|m| m.1).collect())
}

/// Campos que faltam em até 5%. No topo, por formato (campo de um formato só não "falta" nos
/// outros); mais fundo, a base já é o objeto que contém o campo.
pub(crate) fn quase_sempre(
    caminhos: &[Caminho],
    variantes: &[&crate::estrutura::VarianteDiscriminada],
) -> Lista<Quase> {
    let quase =
        |presenca: u64, de: u64| de >= MIN_REGISTROS && presenca < de && (de - presenca) * 20 <= de;
    let mut qs = Vec::new();
    for (indice, c) in caminhos.iter().enumerate() {
        let Seg::Campo(chave) = (match c.segs.last() {
            Some(s) if c.relacao == Relacao::Campo => s,
            _ => continue,
        }) else {
            continue;
        };
        if c.segs.len() > 1 || variantes.is_empty() {
            if quase(c.presenca, c.de) {
                qs.push(Quase {
                    caminho: cortar(&c.caminho),
                    indice,
                    formato: None,
                    topo: c.segs.len() == 1,
                    falta: c.de - c.presenca,
                    de: c.de,
                });
            }
            continue;
        }
        let chave = lossy(chave);
        for v in variantes {
            let Some((_, n)) = v.opcionais.iter().find(|(k, _)| *k == chave) else {
                continue;
            };
            if quase(*n, v.registros.n) {
                qs.push(Quase {
                    caminho: cortar(&c.caminho),
                    indice,
                    formato: Some(cortar(&v.valor)),
                    topo: true,
                    falta: v.registros.n - n,
                    de: v.registros.n,
                });
            }
        }
    }
    qs.sort_by(|a, b| (a.falta * b.de, a.indice).cmp(&(b.falta * a.de, b.indice)));
    lista(qs)
}

pub(crate) fn nulos(caminhos: &[Caminho]) -> Lista<Nulo> {
    lista(
        caminhos
            .iter()
            .enumerate()
            .filter_map(|(indice, c)| {
                let t = &c.tipos[Tipo::Nulo as usize];
                let serve = c.presenca >= MIN_REGISTROS && t.n > 0 && t.n * 5 <= c.presenca;
                serve.then(|| Nulo {
                    caminho: cortar(&c.caminho),
                    indice,
                    n: t.n,
                    de: c.presenca,
                    linha: t.primeira(),
                })
            })
            .collect(),
    )
}

/// Tamanho de cada chave do objeto do topo (valor cru, sem a chave).
fn partes(dados: &[u8]) -> (Vec<Parte>, usize) {
    let dados = sem_bom(dados);
    if primeiro_byte(dados) != Some(b'{') {
        return (Vec::new(), 0);
    }
    let mut ps: Vec<(String, u64)> = sonic_rs::to_object_iter(dados)
        .map_while(Result::ok)
        .map(|(k, v)| (cortar(&k), v.as_raw_str().len() as u64))
        .collect();
    let de = ps.iter().map(|p| p.1).sum();
    ps.sort_by_key(|p| std::cmp::Reverse(p.1));
    let mais = ps.len().saturating_sub(MAX_PARTES);
    ps.truncate(MAX_PARTES);
    (
        ps.into_iter()
            .map(|(chave, bytes)| Parte { chave, bytes, de })
            .collect(),
        mais,
    )
}

/// JSON único para na 1ª quebra: linha e coluna saem da posição do erro no arquivo.
fn quebra_json_unico(dados: &[u8], primeira: u64) -> Quebradas {
    let corpo = sem_bom(dados);
    let q = match erros::validar_linha(corpo, &mut Vec::new()) {
        Err((p, m)) => Quebrada {
            linha: memchr_iter(b'\n', &corpo[..p]).count() as u64,
            coluna: (p - memchr::memrchr(b'\n', &corpo[..p]).map_or(0, |i| i + 1)) as u64,
            motivo: motivo(corpo, p, m),
        },
        Ok(_) => Quebrada {
            linha: primeira,
            coluna: 0,
            motivo: Motivo::ValorInvalido.codigo(),
        },
    };
    Quebradas {
        n: 1,
        motivos: vec![(q.motivo, 1)],
        linhas: vec![q],
    }
}

/// `Motivo::codigo`, trocado quando o texto em volta entrega a causa: vírgula no lugar do ponto
/// decimal (`21,5`) e comentário (`//`, `/*`, `#`).
fn motivo(l: &[u8], p: usize, m: Motivo) -> &'static str {
    let resto = &l[p.min(l.len())..];
    if resto.starts_with(b"//") || resto.starts_with(b"/*") || resto.starts_with(b"#") {
        return "comentario";
    }
    let digito = |i: Option<usize>| i.and_then(|i| l.get(i)).is_some_and(u8::is_ascii_digit);
    // O erro cai no dígito depois da vírgula (dentro de objeto, ali se esperava uma chave).
    if digito(Some(p))
        && p.checked_sub(1).and_then(|i| l.get(i)) == Some(&b',')
        && digito(p.checked_sub(2))
    {
        return "virgula_decimal";
    }
    m.codigo()
}

pub(crate) fn cortar(s: &str) -> String {
    match s.char_indices().nth(MAX_VALOR) {
        Some((i, _)) => format!("{}…", &s[..i]),
        None => s.to_string(),
    }
}

pub(crate) fn lossy(b: &[u8]) -> String {
    String::from_utf8_lossy(b).into_owned()
}

fn sem_aspas(v: &[u8]) -> String {
    let v = v
        .strip_prefix(b"\"")
        .and_then(|v| v.strip_suffix(b"\""))
        .unwrap_or(v);
    cortar(&lossy(v))
}
