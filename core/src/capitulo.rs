//! Capítulo de um formato: o que há de notável só nos registros dele e o schema que os descreve,
//! conferido contra cada um.
//!
//! Duas passadas: a primeira resume os registros do formato, a segunda confere o schema que saiu
//! daí e anota extremos e valores dos campos. Lê `ArquivoLinhas::bytes` (segredos mascarados); só
//! a conferência usa os bytes crus, e dela saem contagens, nunca valores.

use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

use serde::Serialize;

use crate::ArquivoLinhas;
use crate::estrutura::{Aviso, Caminho, Ev, Inferencia, Resumo, Seg, Tipo};
use crate::exportar::{Codigo, do_formato};
use crate::perfil::{coletar, token};
use crate::prova::{campo_formato, e_do_formato, percorrer};
use crate::regua;
use crate::relatorio::{
    Campo, Lista, Misto, Nulo, Quase, com_aviso, cortar, lossy, mistos, nome_tipo, nulos,
    quase_sempre,
};
use crate::validar::{Validacao, compilar};

/// Campos com extremos e valores anotados.
const MAX_CAMPOS: usize = 24;
/// Valores diferentes guardados por campo; com mais que isso, o campo não é de opções.
const MAX_OPCOES: usize = 6;
/// Bytes de um valor guardado; texto maior é conteúdo, não opção.
const MAX_OPCAO: usize = 40;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Capitulo {
    pub valor: String,
    pub registros: u64,
    /// Campos simples fora de listas, na ordem do arquivo.
    pub campos: Vec<CampoDoFormato>,
    pub campos_mais: usize,
    /// O mesmo que no `Relatorio`, contado só no formato. `indice` é o do arquivo todo.
    pub segredos: Lista<Campo>,
    pub tipos_mistos: Lista<Misto>,
    pub numeros_como_texto: Lista<Campo>,
    pub datas_fora_iso: Lista<Campo>,
    pub quase_sempre: Lista<Quase>,
    pub nulos: Lista<Nulo>,
    pub codigo: Codigo,
    pub conferencia: Conferencia,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CampoDoFormato {
    pub caminho: String,
    /// Posição em `Resumo::caminhos` do arquivo todo.
    pub indice: usize,
    /// Só os registros do formato têm o campo: filtrar o arquivo por ele dá no mesmo.
    pub exclusivo: bool,
    /// Em todos os registros do formato, sempre com o mesmo tipo e nunca nulo.
    pub regular: bool,
    /// `numero`, `texto`, `booleano`… `None` se mistura tipos ou só viu nulo.
    pub tipo: Option<&'static str>,
    /// Só inteiros.
    pub inteiro: bool,
    /// Menor e maior, como estão no arquivo (número, ou texto que é sempre número).
    pub extremos: Option<(String, String)>,
    /// JSON cru e em quantos registros, do mais comum para o menos; vazio se são muitos.
    pub valores: Vec<(String, u64)>,
}

/// Registros do formato contra o JSON Schema gerado.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Conferencia {
    pub passam: u64,
    pub falham: u64,
    /// Número além do alcance do JavaScript: nem passa nem falha.
    pub recusados: u64,
}

/// Extremos (valor, texto cru) e contagem dos valores de um campo.
#[derive(Default)]
struct Notas {
    menor: Option<(f64, Vec<u8>)>,
    maior: Option<(f64, Vec<u8>)>,
    valores: Vec<(Vec<u8>, u64)>,
    muitos: bool,
}

impl Notas {
    fn numero(&mut self, cru: &[u8]) {
        let Some(n) = std::str::from_utf8(cru).ok().and_then(|s| s.parse().ok()) else {
            return;
        };
        self.extremo(n, cru);
    }

    fn extremo(&mut self, n: f64, cru: &[u8]) {
        if self.menor.as_ref().is_none_or(|m| n < m.0) {
            self.menor = Some((n, cru.to_vec()));
        }
        if self.maior.as_ref().is_none_or(|m| n > m.0) {
            self.maior = Some((n, cru.to_vec()));
        }
    }

    fn valor(&mut self, v: &[u8], n: u64) {
        if self.muitos {
            return;
        }
        if let Some(x) = self.valores.iter_mut().find(|x| x.0 == v) {
            x.1 += n;
        } else if self.valores.len() == MAX_OPCOES || v.len() > MAX_OPCAO {
            self.muitos = true;
            self.valores = Vec::new();
        } else {
            self.valores.push((v.to_vec(), n));
        }
    }

    fn combinar(&mut self, o: Notas) {
        for (n, cru) in [o.menor, o.maior].into_iter().flatten() {
            self.extremo(n, &cru);
        }
        if o.muitos {
            (self.muitos, self.valores) = (true, Vec::new());
        }
        for (v, n) in o.valores {
            self.valor(&v, n);
        }
    }
}

/// Um campo a anotar.
struct Alvo {
    campo: CampoDoFormato,
    segs: Vec<Seg>,
    textual: bool,
}

/// Capítulo do formato `valor` (como vem em `Relatorio::formatos`). `None` se `cancelar` ligou no
/// meio; `Err` se o arquivo não tem esse formato.
pub fn gerar(
    arquivo: &ArquivoLinhas,
    inf: &Inferencia,
    valor: &str,
    cancelar: &AtomicBool,
) -> Result<Option<Capitulo>, String> {
    let campo = campo_formato(inf)?;
    let [Seg::Campo(chave)] = &campo else {
        unreachable!("o campo do formato é do topo")
    };
    let ds = inf.resumo.discriminadores();
    let cru = regua::escolher(&ds)
        .and_then(|d| d.variantes.iter().find(|v| cortar(&v.valor) == valor))
        .ok_or_else(|| format!("formato {valor} não existe"))?;
    let meu = |evs: &[Ev], b: &[u8]| e_do_formato(evs, b, &campo, |v| lossy(v) == cru.valor);

    let mut r = percorrer(
        arquivo.bytes(),
        inf.entrada,
        cancelar,
        Resumo::default,
        |r: &mut Resumo, reg, evs| {
            if meu(evs, reg.b) {
                r.registrar(evs, reg.b, reg.linha);
            }
        },
        Resumo::combinar,
    );
    if cancelar.load(Relaxed) {
        return Ok(None);
    }
    r.finalizar();
    let codigo = do_formato(&r, chave, cru.valor.as_bytes());
    let validador = compilar(&codigo.schema)?;

    let caminhos = r.caminhos();
    let todos = inf.resumo.caminhos();
    // Um objeto pode virar mapa no arquivo todo e não aqui: o caminho não tem par, e sem par não
    // há o que provar.
    let par = |c: &Caminho| todos.iter().position(|t| t.segs == c.segs);
    let mut alvos = Vec::new();
    for c in &caminhos {
        alvos.extend(par(c).and_then(|i| alvo(c, i, &todos[i], &campo)));
    }
    let campos_mais = alvos.len().saturating_sub(MAX_CAMPOS);
    alvos.truncate(MAX_CAMPOS);

    let novo = || {
        let notas: Vec<Notas> = alvos.iter().map(|_| Notas::default()).collect();
        (Validacao::default(), notas)
    };
    let (v, notas) = percorrer(
        arquivo.bytes(),
        inf.entrada,
        cancelar,
        novo,
        |(v, notas): &mut (Validacao, Vec<Notas>), reg, evs| {
            if !meu(evs, reg.b) {
                return;
            }
            v.conferir(&validador, reg.linha, arquivo.cru_de(reg.b));
            // shortcut: um percurso do registro por campo (até 24); juntar num só, como o `Mapa` do
            // relatório, se o capítulo demorar em arquivo grande.
            for (a, n) in alvos.iter().zip(notas) {
                coletar(
                    evs,
                    &mut 0,
                    reg.b,
                    &a.segs,
                    &mut |ev| match token(ev, reg.b) {
                        None | Some((Tipo::Nulo, _)) => {}
                        Some((Tipo::Inteiro | Tipo::Decimal, t)) => n.numero(t),
                        Some((Tipo::Texto, t)) if a.textual => n.numero(&t[1..t.len() - 1]),
                        Some((_, t)) => n.valor(t, 1),
                    },
                );
            }
        },
        |(v, notas), (ov, onotas)| {
            *v = std::mem::take(v).combinar(ov);
            for (n, o) in notas.iter_mut().zip(onotas) {
                n.combinar(o);
            }
        },
    );
    if cancelar.load(Relaxed) {
        return Ok(None);
    }

    let campos = alvos.into_iter().zip(notas).map(|(a, mut n)| {
        n.valores.sort_by_key(|v| std::cmp::Reverse(v.1));
        CampoDoFormato {
            extremos: n
                .menor
                .zip(n.maior)
                .map(|(a, b)| (cortar(&lossy(&a.1)), cortar(&lossy(&b.1)))),
            valores: n.valores.iter().map(|(v, q)| (lossy(v), *q)).collect(),
            ..a.campo
        }
    });
    let registros = r.registros();
    let mut quase = quase_sempre(&caminhos, &[]);
    for q in quase.itens.iter_mut().filter(|q| q.topo) {
        q.formato = Some(valor.to_string());
    }
    // `indice` passa a ser o do arquivo todo, que é por onde a prova pergunta.
    let global = |i: &mut usize| match par(&caminhos[*i]) {
        Some(g) => {
            *i = g;
            true
        }
        None => false,
    };
    Ok(Some(Capitulo {
        valor: valor.to_string(),
        registros,
        campos: campos.collect(),
        campos_mais,
        segredos: trocar(com_aviso(&caminhos, Aviso::Segredo), |c| {
            global(&mut c.indice)
        }),
        tipos_mistos: trocar(mistos(&caminhos, registros), |c| global(&mut c.indice)),
        numeros_como_texto: trocar(com_aviso(&caminhos, Aviso::NumeroComoTexto), |c| {
            global(&mut c.indice)
        }),
        datas_fora_iso: trocar(com_aviso(&caminhos, Aviso::DataForaIso), |c| {
            global(&mut c.indice)
        }),
        quase_sempre: trocar(quase, |c| global(&mut c.indice)),
        nulos: trocar(nulos(&caminhos), |c| global(&mut c.indice)),
        codigo,
        conferencia: Conferencia {
            passam: v.passam,
            falham: v.falham + v.invalidas,
            recusados: v.recusadas,
        },
    }))
}

fn trocar<T>(mut l: Lista<T>, f: impl FnMut(&mut T) -> bool) -> Lista<T> {
    l.itens.retain_mut(f);
    l
}

/// Campo simples, fora de lista e de mapa, que não é o do formato nem segredo.
fn alvo(c: &Caminho, indice: usize, global: &Caminho, formato: &[Seg]) -> Option<Alvo> {
    let n = |t: Tipo| c.tipos[t as usize].n;
    let serve = !c.segs.is_empty()
        && c.segs.iter().all(|s| matches!(s, Seg::Campo(_)))
        && c.segs != formato
        && n(Tipo::Objeto) + n(Tipo::Lista) == 0
        && ![&c.avisos, &global.avisos]
            .iter()
            .any(|a| a.contains(&Aviso::Segredo));
    let mut tipos: Vec<&'static str> = Tipo::TODOS
        .into_iter()
        .filter(|&t| t != Tipo::Nulo && n(t) > 0)
        .map(nome_tipo)
        .collect();
    tipos.dedup();
    let tipo = match tipos[..] {
        [t] => Some(t),
        _ => None,
    };
    serve.then(|| Alvo {
        campo: CampoDoFormato {
            caminho: cortar(&c.caminho),
            indice,
            exclusivo: c.presenca == global.presenca,
            regular: c.presenca == c.de && n(Tipo::Nulo) == 0 && tipo.is_some(),
            tipo,
            inteiro: tipo == Some("numero") && n(Tipo::Decimal) == 0,
            extremos: None,
            valores: Vec::new(),
        },
        segs: c.segs.clone(),
        textual: c.avisos.contains(&Aviso::NumeroComoTexto),
    })
}
