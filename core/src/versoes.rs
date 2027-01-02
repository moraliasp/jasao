//! Duas versões do mesmo arquivo: que linhas foram consertadas ou quebraram, e a prova de cada
//! mudança do `diff`, com o mesmo registro nos dois lados.
//!
//! Só casa registro com registro quando as duas versões têm a mesma quantidade; senão a prova
//! mostra apenas o lado em que a mudança aparece.

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering::Relaxed};

use serde::Serialize;

use crate::ArquivoLinhas;
use crate::diff::{Detalhe, Mudanca, Regra, diff};
use crate::estrutura::{Aviso, Caminho, Entrada, Inferencia, Resumo, Tipo};
use crate::prova::{Item, MAX_ITENS, Pergunta, mostrar, provar};
use crate::regua::{INVALIDA, VAZIA};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Linhas {
    pub n: u64,
    /// As primeiras `MAX_ITENS`, base 0.
    pub linhas: Vec<u64>,
}

/// Linhas que não eram JSON válido e agora são, e as que eram e deixaram de ser. Recebe as marcas
/// da coluna (`regua`), uma por linha; `None` se as versões não têm a mesma quantidade.
pub fn quebradas(antes: &[AtomicU8], depois: &[AtomicU8]) -> Option<[Linhas; 2]> {
    if antes.len() != depois.len() {
        return None;
    }
    let mut r = [Linhas::default(), Linhas::default()];
    for (i, (a, b)) in antes.iter().zip(depois).enumerate() {
        let (a, b) = (a.load(Relaxed), b.load(Relaxed));
        let qual = match (a == INVALIDA, b == INVALIDA) {
            (true, false) if b != VAZIA => 0,
            (false, true) => 1,
            _ => continue,
        };
        r[qual].n += 1;
        if r[qual].linhas.len() < MAX_ITENS {
            r[qual].linhas.push(i as u64);
        }
    }
    Some(r)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Lado {
    Antes,
    Depois,
}

/// O mesmo registro nas duas versões; `None` no lado que não dá para casar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Par {
    pub registro: u64,
    pub antes: Option<Item>,
    pub depois: Option<Item>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProvaMudanca {
    /// Registros em que a mudança aparece, contados no `lado`.
    pub total: u64,
    pub itens: Vec<Par>,
    /// Para marcar na coluna: o primeiro registro de cada faixa.
    pub posicoes: Vec<u64>,
    /// Versão em que a mudança aparece: o campo novo só existe no depois, o removido só no antes.
    pub lado: Lado,
    /// Os registros foram casados um a um.
    pub pareada: bool,
}

pub type Versao<'a> = (&'a ArquivoLinhas, &'a Inferencia);

/// Onde a mudança `qual` (posição em `diff(antes, depois)`) aparece. `None` se cancelada.
pub fn provar_mudanca(
    antes: Versao,
    depois: Versao,
    qual: usize,
    faixas: usize,
    cancelar: &AtomicBool,
) -> Result<Option<ProvaMudanca>, String> {
    let (ra, rb) = (&antes.1.resumo, &depois.1.resumo);
    let m = diff(ra, rb).into_iter().nth(qual);
    let m = m.ok_or_else(|| format!("mudança {qual} não existe"))?;
    let lado = lado(&m);
    let (aqui, outra) = match lado {
        Lado::Antes => (antes, depois),
        Lado::Depois => (depois, antes),
    };
    let (indice, c) = achar(&aqui.1.resumo, &m.caminho)
        .ok_or_else(|| format!("caminho {} não existe", m.caminho))?;
    let Some(p) = provar(
        aqui.0,
        aqui.1,
        &pergunta(&m, indice),
        None,
        faixas,
        cancelar,
    )?
    else {
        return Ok(None);
    };
    let pareada = casam(antes, depois);
    let segredo =
        |r: &Resumo| achar(r, &m.caminho).is_some_and(|(_, c)| c.avisos.contains(&Aviso::Segredo));
    let mut pares = if pareada {
        let ns: Vec<u64> = p.itens.iter().map(|i| i.registro).collect();
        mostrar(outra.0, outra.1, &ns, &c.segs, cancelar)
    } else {
        Vec::new()
    };
    let mut itens = p.itens;
    // Segredo num lado vale para os dois: a prova diz onde está, nunca o que é.
    if segredo(ra) || segredo(rb) {
        for i in itens.iter_mut().chain(pares.iter_mut().flatten()) {
            if !i.marca.is_empty() {
                (i.marca, i.depois) = ("•••".into(), String::new());
            }
        }
    }
    let mut pares = pares.into_iter();
    let itens = itens.into_iter().map(|i| {
        let (registro, o) = (i.registro, pares.next().flatten());
        let (antes, depois) = match lado {
            Lado::Antes => (Some(i), o),
            Lado::Depois => (o, Some(i)),
        };
        Par {
            registro,
            antes,
            depois,
        }
    });
    let r = ProvaMudanca {
        total: p.total,
        itens: itens.collect(),
        posicoes: p.posicoes,
        lado,
        pareada,
    };
    Ok((!cancelar.load(Relaxed)).then_some(r))
}

fn achar(r: &Resumo, caminho: &str) -> Option<(usize, Caminho)> {
    let mut cs = r.caminhos().into_iter().enumerate();
    cs.find(|(_, c)| c.caminho == caminho)
}

fn casam(a: Versao, b: Versao) -> bool {
    let n = |v: Versao| match v.1.entrada {
        Entrada::JsonUnico => v.1.resumo.registros(),
        _ => v.0.linhas() as u64,
    };
    a.1.entrada == b.1.entrada && n(a) == n(b)
}

fn lado(m: &Mudanca) -> Lado {
    match m.regra {
        Regra::CampoRemovido
        | Regra::VirouObrigatorio
        | Regra::TipoEstreitado
        | Regra::VarianteRemovida => Lado::Antes,
        _ => Lado::Depois,
    }
}

fn pergunta(m: &Mudanca, indice: usize) -> Pergunta {
    match (&m.regra, &m.detalhe) {
        (_, Detalhe::Variante(v)) => Pergunta::Valor {
            indice,
            valor: format!("\"{v}\""),
        },
        (_, Detalhe::Tipos(a, b)) => {
            let (aqui, outro) = match lado(m) {
                Lado::Antes => (a, b),
                Lado::Depois => (b, a),
            };
            // Decimal aceita inteiro, como no `diff`.
            let novo = |t: &&Tipo| {
                !outro.contains(t) && !(**t == Tipo::Inteiro && outro.contains(&Tipo::Decimal))
            };
            let tipos = aqui.iter().filter(novo).map(|t| t.nome().to_string());
            Pergunta::Tipo {
                indice,
                tipos: tipos.collect(),
            }
        }
        (Regra::VirouObrigatorio | Regra::VirouOpcional, _) => Pergunta::Falta {
            indice,
            formato: None,
        },
        _ => Pergunta::Tem { indice },
    }
}
