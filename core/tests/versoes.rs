//! Comparação de versões: linhas consertadas e quebradas, e a prova com o mesmo registro dos
//! dois lados.

use std::sync::atomic::{AtomicBool, AtomicU8};

use nucleo::ArquivoLinhas;
use nucleo::diff::{Regra, diff};
use nucleo::estrutura::{Inferencia, inferir};
use nucleo::regua::{INVALIDA, NEUTRO, VAZIA};
use nucleo::versoes::{Lado, ProvaMudanca, provar_mudanca, quebradas};

fn abrir(texto: &str) -> (ArquivoLinhas, Inferencia) {
    let a = ArquivoLinhas::estatico(Box::leak(texto.to_string().into_bytes().into_boxed_slice()));
    let inf = inferir(a.bytes(), &AtomicBool::new(false), |_| {});
    (a, inf)
}

fn prova(antes: &str, depois: &str, regra: Regra) -> ProvaMudanca {
    let ((a, ia), (b, ib)) = (abrir(antes), abrir(depois));
    let ms = diff(&ia.resumo, &ib.resumo);
    let qual = ms
        .iter()
        .position(|m| m.regra == regra)
        .expect("a mudança existe");
    provar_mudanca((&a, &ia), (&b, &ib), qual, 100, &AtomicBool::new(false))
        .unwrap()
        .unwrap()
}

fn marcas(p: &ProvaMudanca) -> Vec<(u64, Option<&str>, Option<&str>)> {
    let m = |i: &Option<nucleo::prova::Item>| i.as_ref().map(|i| i.marca.clone().leak() as &str);
    p.itens
        .iter()
        .map(|i| (i.registro, m(&i.antes), m(&i.depois)))
        .collect()
}

#[test]
fn consertadas_e_novas_quebradas_sem_contar_vazia() {
    let m = |v: &[u8]| v.iter().map(|&x| AtomicU8::new(x)).collect::<Vec<_>>();
    let a = m(&[INVALIDA, NEUTRO, INVALIDA, 1, INVALIDA]);
    let b = m(&[1, INVALIDA, INVALIDA, 2, VAZIA]);
    let [ok, ruim] = quebradas(&a, &b).unwrap();
    assert_eq!((ok.n, ok.linhas), (1, vec![0]));
    assert_eq!((ruim.n, ruim.linhas), (1, vec![1]));
    assert!(quebradas(&a, &b[1..]).is_none());
}

#[test]
fn tipo_trocado_mostra_a_mesma_linha_nos_dois_lados() {
    let p = prova(
        "{\"id\":1}\n{\"id\":2,\"t\":\"21.7\"}\n{\"id\":3,\"t\":\"8\"}\n",
        "{\"id\":1}\n{\"id\":2,\"t\":21.7}\n{\"id\":3,\"t\":8}\n",
        Regra::TipoTrocado,
    );
    assert_eq!((p.total, p.lado, p.pareada), (2, Lado::Depois, true));
    assert_eq!(
        marcas(&p),
        [
            (1, Some("\"21.7\""), Some("21.7")),
            (2, Some("\"8\""), Some("8"))
        ]
    );
}

/// O campo removido só existe no antes, mesmo na lista de um JSON único.
#[test]
fn campo_removido_aponta_para_o_antes() {
    let p = prova(
        r#"[{"a":1,"b":2},{"a":3},{"a":4,"b":5}]"#,
        r#"[{"a":1},{"a":3},{"a":4}]"#,
        Regra::CampoRemovido,
    );
    assert_eq!((p.total, p.lado), (2, Lado::Antes));
    assert_eq!(
        marcas(&p),
        [(0, Some("2"), Some("")), (2, Some("5"), Some(""))]
    );
}

#[test]
fn quantidades_diferentes_nao_casam_registro() {
    let p = prova(
        "{\"a\":1}\n",
        "{\"a\":1}\n{\"a\":2,\"c\":3}\n",
        Regra::CampoNovoOpcional,
    );
    assert!(!p.pareada);
    assert_eq!(marcas(&p), [(1, None, Some("3"))]);
}

#[test]
fn segredo_nunca_sai_de_nenhum_lado() {
    let p = prova(
        "{\"senha\":\"abacate-77\"}\n{\"senha\":\"abacate-78\"}\n",
        "{\"senha\":7755}\n{\"senha\":7756}\n",
        Regra::TipoTrocado,
    );
    let tudo = format!("{p:?}");
    assert!(!tudo.contains("abacate") && !tudo.contains("775"), "{tudo}");
}
