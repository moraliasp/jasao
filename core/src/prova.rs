//! Prova de uma frase do relatório: os registros de onde o número saiu, com o pedaço que importa
//! recortado do próprio arquivo, e onde eles caem na coluna.
//!
//! Lê `ArquivoLinhas::bytes`, que já vem com os segredos mascarados. Conta tudo, mas guarda só os
//! `MAX_ITENS` primeiros registros e uma posição por faixa da coluna.

use std::ops::Range;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

use memchr::memchr_iter;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::ArquivoLinhas;
use crate::busca::fatiar;
use crate::estrutura::{Aviso, Entrada, Ev, Inferencia, Leitor, Seg, Tipo, registros_json_unico};
use crate::linhas::BOM;
use crate::perfil::{coletar, e_comum, token};
use crate::regua;
use crate::relatorio::{cortar, lossy, nome_tipo};

pub const MAX_ITENS: usize = 50;
const BLOCO: usize = 1 << 20;
/// Itens de uma lista por tarefa.
const LOTE: usize = 256;
/// Caracteres mostrados antes e depois do pedaço marcado.
const ANTES: usize = 32;
const DEPOIS: usize = 120;
const MARCA: usize = 80;

/// `indice` é a posição em `Resumo::caminhos`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "tipo", rename_all = "lowercase")]
pub enum Pergunta {
    /// Trechos do arquivo em `(linha, coluna)`: as quebradas que o relatório já achou.
    Quebradas { linhas: Vec<(u64, u64)> },
    /// Registros em que o campo tem o valor cru (`"erro"`, `501`, `null`).
    Valor { indice: usize, valor: String },
    /// Registros em que o campo existe.
    Tem { indice: usize },
    /// Registros em que o campo falta; com `formato`, só nos registros dele.
    Falta {
        indice: usize,
        formato: Option<String>,
    },
    /// Registros em que o campo tem um tipo que não é `principal` nem nulo.
    Tipos { indice: usize, principal: String },
    /// Registros em que o campo tem um destes tipos (`Tipo::nome`).
    Tipo { indice: usize, tipos: Vec<String> },
    /// Registros de `ini` a `fim`, base 0, as duas pontas incluídas.
    Faixa { ini: u64, fim: u64 },
    /// O que há dentro de uma chave do topo.
    Parte { chave: String },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Prova {
    /// Registros (ou itens da parte) ao todo; `itens` traz os primeiros.
    pub total: u64,
    pub itens: Vec<Item>,
    /// Registros para marcar na coluna: o primeiro de cada faixa, em ordem.
    pub posicoes: Vec<u64>,
    /// Linha e byte do valor da parte (ver `Arvore::revelar`).
    pub onde: Option<(u64, u64)>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Item {
    /// Base 0: a linha do JSONL, a posição na lista ou o item dentro da parte.
    pub registro: u64,
    /// Linha do arquivo e byte nela, para abrir nos registros.
    pub linha: u64,
    pub byte: u64,
    /// Chave do item, quando a parte é um objeto.
    pub chave: Option<String>,
    pub antes: String,
    pub marca: String,
    pub depois: String,
    /// Camada da coluna; quem tem as marcas preenche.
    pub cor: u8,
}

/// Registro achado: número, onde começa no arquivo, tamanho e o pedaço a marcar dentro dele.
type Achado = (u64, usize, usize, Range<usize>);

/// Responde `p`. `None` se `cancelar` ligou no meio; `Err` se o campo não existe.
/// `faixas` é em quantos pedaços a coluna se divide. Com `formato`, as perguntas sobre um campo
/// olham só os registros dele.
pub fn provar(
    arquivo: &ArquivoLinhas,
    inf: &Inferencia,
    p: &Pergunta,
    formato: Option<&str>,
    faixas: usize,
    cancelar: &AtomicBool,
) -> Result<Option<Prova>, String> {
    let caminho = |indice: usize| {
        let c = inf.resumo.caminhos().into_iter().nth(indice);
        c.ok_or_else(|| format!("caminho {indice} não existe"))
    };
    let segs = |indice| caminho(indice).map(|c| c.segs);
    // Segredo: a prova diz onde está, nunca o que é. Perguntar por um valor já seria contar.
    let segredo = |indice| caminho(indice).map(|c| c.avisos.contains(&Aviso::Segredo));
    let formato = match p {
        Pergunta::Falta { formato: f, .. } => f.as_deref().or(formato),
        _ => formato,
    };
    let do_formato = match formato {
        Some(f) => Some((campo_formato(inf)?, f)),
        None => None,
    };
    let varrer = |teste: &Teste| {
        let filtrado = |evs: &[Ev], b: &[u8]| {
            let serve = do_formato
                .as_ref()
                .is_none_or(|(c, f)| e_do_formato(evs, b, c, |v| cortar(&lossy(v)) == *f));
            serve.then(|| teste(evs, b)).flatten()
        };
        varrer(arquivo, inf, &filtrado, faixas, cancelar)
    };
    let mut prova = match p {
        Pergunta::Quebradas { linhas } => quebradas(arquivo, linhas),
        Pergunta::Faixa { ini, fim } => faixa(arquivo, inf, *ini, *fim, cancelar),
        Pergunta::Parte { chave } => parte(arquivo, chave, cancelar),
        Pergunta::Valor { indice, valor } => {
            if segredo(*indice)? && valor != "null" {
                return Err(format!("caminho {indice} tem segredo"));
            }
            let s = segs(*indice)?;
            varrer(&|evs, b| achar(evs, b, &s, |_, t| e_comum(t, valor)))
        }
        Pergunta::Tem { indice } => {
            let s = segs(*indice)?;
            varrer(&|evs, b| {
                let mut n = 0;
                coletar(evs, &mut 0, b, &s, &mut |_| n += 1);
                (n > 0).then(|| achar(evs, b, &s, |_, _| true).unwrap_or(0..0))
            })
        }
        Pergunta::Tipos { indice, principal } => {
            let s = segs(*indice)?;
            let outro = |t: Tipo| t != Tipo::Nulo && nome_tipo(t) != principal;
            varrer(&|evs, b| achar_tipo(evs, b, &s, outro))
        }
        Pergunta::Tipo { indice, tipos } => {
            let s = segs(*indice)?;
            varrer(&|evs, b| achar_tipo(evs, b, &s, |t| tipos.iter().any(|x| x == t.nome())))
        }
        Pergunta::Falta { indice, .. } => {
            let s = segs(*indice)?;
            let pai = &s[..s.len().saturating_sub(1)];
            varrer(&|evs, b| {
                let (mut objetos, mut com) = (0, 0);
                coletar(evs, &mut 0, b, pai, &mut |ev| {
                    objetos += usize::from(ev == Ev::Obj);
                });
                coletar(evs, &mut 0, b, &s, &mut |_| com += 1);
                (com < objetos).then_some(0..0)
            })
        }
    };
    if let Pergunta::Tem { indice } | Pergunta::Tipos { indice, .. } | Pergunta::Tipo { indice, .. } =
        p
        && segredo(*indice)?
    {
        for i in &mut prova.itens {
            (i.marca, i.depois) = ("•••".into(), String::new());
        }
    }
    Ok((!cancelar.load(Relaxed)).then_some(prova))
}

/// Chave crua do campo que separa os formatos.
pub(crate) fn campo_formato(inf: &Inferencia) -> Result<[Seg; 1], String> {
    let ds = inf.resumo.discriminadores();
    let d = regua::escolher(&ds).ok_or("arquivo sem formatos")?;
    Ok([Seg::Campo(d.cru.clone())])
}

/// O valor (cru, sem aspas) do campo que separa os formatos passa em `serve`.
pub(crate) fn e_do_formato(
    evs: &[Ev],
    b: &[u8],
    campo: &[Seg],
    serve: impl Fn(&[u8]) -> bool,
) -> bool {
    let mut primeiro = None;
    coletar(evs, &mut 0, b, campo, &mut |ev| {
        primeiro.get_or_insert(ev);
    });
    matches!(primeiro, Some(Ev::Texto(a, z)) if serve(&b[a..z]))
}

/// Recebe os eventos e os bytes de um registro válido; devolve o que marcar se ele serve de prova
/// (vazio: o registro serve, mas não há um pedaço só para marcar).
type Teste<'a> = dyn Fn(&[Ev], &[u8]) -> Option<Range<usize>> + Sync + 'a;

/// Primeiro valor simples do caminho que passa em `serve`.
fn achar(
    evs: &[Ev],
    b: &[u8],
    segs: &[Seg],
    serve: impl Fn(Tipo, &[u8]) -> bool,
) -> Option<Range<usize>> {
    let mut r = None;
    coletar(evs, &mut 0, b, segs, &mut |ev| {
        if let (None, Some((t, v))) = (&r, token(ev, b))
            && serve(t, v)
        {
            let ini = v.as_ptr() as usize - b.as_ptr() as usize;
            r = Some(ini..ini + v.len());
        }
    });
    r
}

/// Primeiro valor do caminho com um tipo que passa em `serve`; objeto e lista não têm pedaço a
/// marcar.
fn achar_tipo(
    evs: &[Ev],
    b: &[u8],
    segs: &[Seg],
    serve: impl Fn(Tipo) -> bool,
) -> Option<Range<usize>> {
    let mut composto = false;
    coletar(evs, &mut 0, b, segs, &mut |ev| {
        composto |= match ev {
            Ev::Obj => serve(Tipo::Objeto),
            Ev::Lista => serve(Tipo::Lista),
            _ => false,
        };
    });
    achar(evs, b, segs, |t, _| serve(t)).or(composto.then_some(0..0))
}

/// Os registros `ns` (em ordem), com o primeiro valor simples do caminho marcado; `None` se o
/// registro não existe.
pub(crate) fn mostrar(
    arquivo: &ArquivoLinhas,
    inf: &Inferencia,
    ns: &[u64],
    segs: &[Seg],
    cancelar: &AtomicBool,
) -> Vec<Option<Item>> {
    let (mut l, mut evs) = (Leitor::default(), Vec::new());
    let mut um = |n: u64, onde: (u64, u64), b: &[u8]| {
        evs.clear();
        l.p = 0;
        let m = if l.valor(b, &mut evs) {
            achar(&evs, b, segs, |_, _| true)
        } else {
            None
        };
        item(n, onde, b, m.unwrap_or(0..0))
    };
    if inf.entrada != Entrada::JsonUnico {
        let linha = |&n: &u64| {
            let b = *arquivo.janela(n as usize, 1).first()?;
            Some(um(n, (n, 0), b))
        };
        return ns.iter().map(linha).collect();
    }
    let dados = arquivo.bytes();
    let (mut saida, mut n) = (Vec::new(), 0);
    registros_json_unico(dados, cancelar, |_, b| {
        if ns.get(saida.len()) == Some(&n) {
            let onde = posicao(arquivo, b.as_ptr() as usize - dados.as_ptr() as usize);
            saida.push(Some(um(n, onde, b)));
        }
        n += 1;
        saida.len() < ns.len()
    });
    saida.resize(ns.len(), None);
    saida
}

#[derive(Default)]
struct Acumulado {
    total: u64,
    achados: Vec<Achado>,
    posicoes: Vec<u64>,
}

impl Acumulado {
    /// `faixa` diz em que pedaço da coluna o registro cai.
    fn por(&mut self, a: Achado, faixa: &impl Fn(u64) -> u64) {
        self.total += 1;
        if self.posicoes.last().map(|&u| faixa(u)) != Some(faixa(a.0)) {
            self.posicoes.push(a.0);
        }
        if self.achados.len() < MAX_ITENS {
            self.achados.push(a);
        }
    }

    fn combinar(&mut self, o: Acumulado, faixa: &impl Fn(u64) -> u64) {
        self.total += o.total;
        // A faixa pode atravessar a divisa entre blocos.
        let ultima = self.posicoes.last().map(|&u| faixa(u));
        let repete = ultima.is_some() && ultima == o.posicoes.first().map(|&p| faixa(p));
        self.posicoes
            .extend(o.posicoes.into_iter().skip(usize::from(repete)));
        let cabem = MAX_ITENS - self.achados.len();
        self.achados.extend(o.achados.into_iter().take(cabem));
    }
}

/// Um registro válido: posição (linha do JSONL ou item da lista), linha onde começa e bytes.
#[derive(Clone, Copy)]
pub(crate) struct Registro<'a> {
    pub n: u64,
    pub linha: u64,
    pub b: &'a [u8],
}

/// Passa cada registro válido por `ver`, em paralelo, e junta os parciais na ordem do arquivo.
/// Linha em branco e registro inválido ficam de fora. Parado por `cancelar`, devolve o que viu.
pub(crate) fn percorrer<'a, T: Send>(
    dados: &'a [u8],
    entrada: Entrada,
    cancelar: &AtomicBool,
    novo: impl Fn() -> T + Sync,
    ver: impl Fn(&mut T, Registro<'a>, &[Ev]) + Sync,
    juntar: impl Fn(&mut T, T) + Sync,
) -> T {
    let soma = |mut a: T, b: T| {
        juntar(&mut a, b);
        a
    };
    if entrada == Entrada::JsonUnico {
        let lote_visto = |lote: &[Registro<'a>]| {
            let parcial = |rs: &[Registro<'a>]| {
                let (mut ac, mut l, mut evs) = (novo(), Leitor::default(), Vec::new());
                for &r in rs {
                    evs.clear();
                    l.p = 0;
                    if !cancelar.load(Relaxed) && l.valor(r.b, &mut evs) {
                        let b = &r.b[..l.p];
                        ver(&mut ac, Registro { b, ..r }, &evs);
                    }
                }
                ac
            };
            lote.par_chunks(LOTE).map(parcial).reduce(&novo, soma)
        };
        let (mut ac, mut lote, mut n) = (novo(), Vec::new(), 0);
        registros_json_unico(dados, cancelar, |linha, b| {
            lote.push(Registro { n, linha, b });
            n += 1;
            if lote.len() == LOTE * 16 {
                juntar(&mut ac, lote_visto(&lote));
                lote.clear();
            }
            true
        });
        juntar(&mut ac, lote_visto(&lote));
        return ac;
    }
    let base = if dados.starts_with(BOM) { BOM.len() } else { 0 };
    let blocos = fatiar(dados, base, BLOCO);
    let quantas: Vec<u64> = blocos
        .par_iter()
        .map(|r| memchr_iter(b'\n', &dados[r.clone()]).count() as u64)
        .collect();
    let mut n = 0;
    let linha0: Vec<u64> = quantas
        .iter()
        .map(|q| {
            n += q;
            n - q
        })
        .collect();
    blocos
        .par_iter()
        .zip(linha0)
        .map(|(r, l0)| {
            let (mut ac, mut l, mut evs) = (novo(), Leitor::default(), Vec::new());
            let b = &dados[r.clone()];
            let corpo = b.strip_suffix(b"\n").unwrap_or(b);
            for (n, b) in (l0..).zip(corpo.split(|&c| c == b'\n')) {
                if cancelar.load(Relaxed) {
                    break;
                }
                evs.clear();
                l.p = 0;
                let vazia = b.iter().all(|c| matches!(c, b' ' | b'\t' | b'\r'));
                if !vazia && l.valor(b, &mut evs) && l.resto_vazio(b) {
                    ver(&mut ac, Registro { n, linha: n, b }, &evs);
                }
            }
            ac
        })
        .reduce(&novo, soma)
}

fn varrer(
    arquivo: &ArquivoLinhas,
    inf: &Inferencia,
    teste: &Teste,
    faixas: usize,
    cancelar: &AtomicBool,
) -> Prova {
    let dados = arquivo.bytes();
    let lista = inf.entrada == Entrada::JsonUnico;
    let registros = if lista {
        inf.resumo.registros()
    } else {
        arquivo.linhas() as u64
    }
    .max(1);
    let faixa = |r: u64| r * faixas.max(1) as u64 / registros;
    let ac = percorrer(
        dados,
        inf.entrada,
        cancelar,
        Acumulado::default,
        |ac: &mut Acumulado, r, evs| {
            if let Some(m) = teste(evs, r.b) {
                let ini = r.b.as_ptr() as usize - dados.as_ptr() as usize;
                ac.por((r.n, ini, r.b.len(), m), &faixa);
            }
        },
        |a, b| a.combinar(b, &faixa),
    );
    let itens = ac.achados.into_iter().map(|(r, ini, n, m)| {
        let (linha, byte) = posicao(arquivo, ini);
        let b = &dados[ini..ini + n];
        item(r, (if lista { linha } else { r }, byte), b, m)
    });
    Prova {
        total: ac.total,
        itens: itens.collect(),
        posicoes: ac.posicoes,
        onde: None,
    }
}

/// Linha do byte `b` do arquivo, e o byte dentro dela.
fn posicao(arquivo: &ArquivoLinhas, b: usize) -> (u64, u64) {
    let (linha, ini) = arquivo.linha_do_byte(b).unwrap_or((0, 0));
    (linha as u64, (b - ini) as u64)
}

fn faixa(
    arquivo: &ArquivoLinhas,
    inf: &Inferencia,
    ini: u64,
    fim: u64,
    cancelar: &AtomicBool,
) -> Prova {
    let mut itens = Vec::new();
    let total;
    if inf.entrada == Entrada::JsonUnico {
        let dados = arquivo.bytes();
        let mut r = 0;
        registros_json_unico(dados, cancelar, |_, b| {
            if r >= ini {
                let onde = posicao(arquivo, b.as_ptr() as usize - dados.as_ptr() as usize);
                itens.push(item(r, onde, b, 0..0));
            }
            r += 1;
            r <= fim && itens.len() < MAX_ITENS
        });
        total = (fim + 1).min(inf.resumo.registros()).saturating_sub(ini);
    } else {
        total = (fim + 1).min(arquivo.linhas() as u64).saturating_sub(ini);
        let linhas = arquivo.janela(ini as usize, total.min(MAX_ITENS as u64) as usize);
        itens.extend((ini..).zip(linhas).map(|(r, b)| item(r, (r, 0), b, 0..0)));
    }
    Prova {
        total,
        itens,
        ..Prova::default()
    }
}

fn quebradas(arquivo: &ArquivoLinhas, linhas: &[(u64, u64)]) -> Prova {
    let itens: Vec<Item> = linhas
        .iter()
        .take(MAX_ITENS)
        .filter_map(|&(linha, coluna)| {
            let b = *arquivo.janela(linha as usize, 1).first()?;
            Some(item(linha, (linha, coluna), b, errado(b, coluna as usize)))
        })
        .collect();
    Prova {
        total: itens.len() as u64,
        posicoes: linhas.iter().map(|l| l.0).collect(),
        itens,
        onde: None,
    }
}

/// O pedaço a marcar em volta do byte do erro: a palavra inteira, não uma letra dela.
fn errado(b: &[u8], p: usize) -> Range<usize> {
    // Linha cortada: o erro é o que não está lá.
    if p >= b.len() {
        return b.len()..b.len();
    }
    let palavra = |c: &u8| c.is_ascii_alphanumeric() || *c >= 0x80 || b"._-+'".contains(c);
    let volta = |p: usize| p - b[..p].iter().rev().take_while(|c| palavra(c)).count();
    let mut ini = volta(p);
    let mut fim = p + b[p..].iter().take_while(|c| palavra(c)).count();
    // `21,5`: a vírgula e o número antes dela são parte do erro.
    if ini > 1 && b[ini - 1] == b',' && b[ini - 2].is_ascii_digit() && fim > ini {
        ini = volta(ini - 1);
    }
    if fim == ini {
        fim = p + 1;
    }
    ini..fim
}

fn parte(arquivo: &ArquivoLinhas, chave: &str, cancelar: &AtomicBool) -> Prova {
    let dados = arquivo.bytes();
    let corpo = dados.strip_prefix(BOM).unwrap_or(dados);
    let achada = sonic_rs::to_object_iter(corpo)
        .take_while(|_| !cancelar.load(Relaxed))
        .map_while(Result::ok)
        .find(|(k, _)| cortar(k) == chave);
    let Some((_, v)) = achada else {
        return Prova::default();
    };
    let onde = |cru: &str| posicao(arquivo, cru.as_ptr() as usize - dados.as_ptr() as usize);
    let cru = v.as_raw_str();
    let mut prova = Prova {
        onde: Some(onde(cru)),
        ..Prova::default()
    };
    let mut por = |chave: Option<String>, v: &str| {
        if prova.itens.len() < MAX_ITENS {
            let i = item(prova.total, onde(v), v.as_bytes(), 0..0);
            prova.itens.push(Item { chave, ..i });
        }
        prova.total += 1;
        !cancelar.load(Relaxed)
    };
    match cru.as_bytes().first() {
        Some(b'{') => {
            for (k, v) in sonic_rs::to_object_iter(cru).map_while(Result::ok) {
                if !por(Some(cortar(&k)), v.as_raw_str()) {
                    break;
                }
            }
        }
        Some(b'[') => {
            for v in sonic_rs::to_array_iter(cru).map_while(Result::ok) {
                if !por(None, v.as_raw_str()) {
                    break;
                }
            }
        }
        _ => {
            por(None, cru);
        }
    }
    prova
}

fn item(registro: u64, (linha, byte): (u64, u64), b: &[u8], marca: Range<usize>) -> Item {
    let antes = legivel(&b[marca.start.saturating_sub(ANTES * 8)..marca.start]);
    let depois = legivel(&b[marca.end..(marca.end + DEPOIS * 4).min(b.len())]);
    let pular = antes.chars().count().saturating_sub(ANTES);
    Item {
        registro,
        linha,
        byte,
        chave: None,
        antes: match antes.char_indices().nth(pular) {
            Some((i, _)) if pular > 0 => format!("…{}", &antes[i..]),
            _ => antes,
        },
        marca: encurtar(
            legivel(&b[marca.start..marca.end.min(marca.start + MARCA * 4)]),
            MARCA,
        ),
        depois: encurtar(depois, DEPOIS),
        cor: 0,
    }
}

fn encurtar(s: String, max: usize) -> String {
    match s.char_indices().nth(max) {
        Some((i, _)) => format!("{}…", &s[..i]),
        None => s,
    }
}

/// Texto de uma linha só: quebra e recuo de JSON identado viram um espaço. Janela que corta um
/// caractere ao meio perde só esse caractere.
fn legivel(b: &[u8]) -> String {
    let pe = |c: &u8| c & 0xC0 == 0x80;
    let ini = b.iter().take(3).take_while(|c| pe(c)).count();
    let b = &b[ini..];
    let fim = match std::str::from_utf8(b) {
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        _ => b.len(),
    };
    let texto = String::from_utf8_lossy(&b[..fim]);
    let mut s = String::with_capacity(texto.len());
    for (i, l) in texto.split(['\n', '\r', '\t']).enumerate() {
        if i == 0 {
            s.push_str(l);
            continue;
        }
        let l = l.trim_start_matches(' ');
        if !l.is_empty() {
            if !s.ends_with(' ') && !s.is_empty() {
                s.push(' ');
            }
            s.push_str(l);
        }
    }
    s
}
