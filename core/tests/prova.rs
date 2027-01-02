//! Prova: cada pergunta do relatório recontada à mão, o recorte marcado e o segredo mascarado.

use std::sync::atomic::AtomicBool;

use nucleo::ArquivoLinhas;
use nucleo::estrutura::{Inferencia, inferir};
use nucleo::prova::{MAX_ITENS, Pergunta, Prova, provar};
use nucleo::relatorio::gerar;
use serde_json::{Value, json};

fn abrir(texto: &str) -> (ArquivoLinhas, Inferencia) {
    let a = ArquivoLinhas::estatico(Box::leak(texto.to_string().into_bytes().into_boxed_slice()));
    let inf = inferir(a.bytes(), &AtomicBool::new(false), |_| {});
    (a, inf)
}

fn prova(texto: &str, p: &Pergunta, faixas: usize) -> Prova {
    let (a, inf) = abrir(texto);
    provar(&a, &inf, p, None, faixas, &AtomicBool::new(false))
        .unwrap()
        .unwrap()
}

fn indice(texto: &str, caminho: &str) -> usize {
    let (_, inf) = abrir(texto);
    let cs = inf.resumo.caminhos();
    cs.iter().position(|c| c.caminho == caminho).unwrap()
}

fn linhas(vs: impl IntoIterator<Item = Value>) -> String {
    vs.into_iter().map(|v| format!("{v}\n")).collect()
}

fn registros(p: &Prova) -> Vec<u64> {
    p.itens.iter().map(|i| i.registro).collect()
}

/// A mesma lista de registros como JSONL e como JSON único: a prova é a mesma.
#[test]
fn valor_conta_tudo_guarda_os_primeiros_e_marca_o_pedaco() {
    let vs: Vec<Value> = (0..3_000)
        .map(|i| json!({"id": i, "status": if i % 7 == 0 { "erro" } else { "ok" }, "z": 1}))
        .collect();
    for texto in [
        linhas(vs.clone()),
        serde_json::to_string_pretty(&vs).unwrap(),
    ] {
        let p = Pergunta::Valor {
            indice: indice(&texto, ".status"),
            valor: "\"erro\"".into(),
        };
        let r = prova(&texto, &p, 100);
        assert_eq!(r.total, (0..3_000).filter(|i| i % 7 == 0).count() as u64);
        let esperado: Vec<u64> = (0..MAX_ITENS as u64).map(|i| i * 7).collect();
        assert_eq!(registros(&r), esperado);
        // Uma por faixa de 30 registros: a primeira que cai nela.
        assert_eq!(r.posicoes.len(), 100);
        assert!(r.posicoes.windows(2).all(|w| w[0] / 30 < w[1] / 30));
        let i = &r.itens[1];
        assert_eq!(i.marca, "\"erro\"");
        assert!(i.antes.contains("\"id\""), "{i:?}");
        assert!(i.depois.starts_with(',') && i.depois.contains("\"z\""));
        assert!(!i.depois.contains('\n') && !i.depois.contains("  "));
    }
}

#[test]
fn posicao_do_item_numa_lista_aponta_para_o_arquivo() {
    let texto = "[\n  {\"a\": 1},\n  {\"a\": 2}, {\"a\": 1}\n]";
    let p = Pergunta::Valor {
        indice: indice(texto, ".a"),
        valor: "1".into(),
    };
    let r = prova(texto, &p, 10);
    let onde: Vec<_> = r
        .itens
        .iter()
        .map(|i| (i.registro, i.linha, i.byte))
        .collect();
    assert_eq!(onde, [(0, 1, 2), (2, 2, 12)]);
}

#[test]
fn falta_respeita_o_formato_e_o_objeto_de_dentro() {
    let texto = linhas((0..200).map(|i| match i % 4 {
        0 if i == 8 => json!({"tipo": "a"}),
        0 | 1 => json!({"tipo": "a", "x": i}),
        _ if i == 50 => json!({"tipo": "b", "u": {"k": 1}}),
        _ => json!({"tipo": "b", "u": {"k": 1, "n": 2}}),
    }));
    let falta = |caminho: &str, formato: Option<&str>| {
        let p = Pergunta::Falta {
            indice: indice(&texto, caminho),
            formato: formato.map(Into::into),
        };
        registros(&prova(&texto, &p, 10))
    };
    assert_eq!(falta(".x", Some("a")), [8]);
    assert_eq!(falta(".u.n", None), [50]);
    assert!(falta(".x", None).len() > 1);
}

#[test]
fn tipos_e_tem() {
    let texto = linhas([
        json!({"v": 1}),
        json!({"v": "x"}),
        json!({"v": null}),
        json!({"v": {"k": 1}}),
        json!({"w": 1.5}),
        json!({"v": 2.5}),
    ]);
    let indice = indice(&texto, ".v");
    let p = Pergunta::Tipos {
        indice,
        principal: "numero".into(),
    };
    let r = prova(&texto, &p, 10);
    assert_eq!(registros(&r), [1, 3]);
    assert_eq!(r.itens[0].marca, "\"x\"");
    assert_eq!(
        registros(&prova(&texto, &Pergunta::Tem { indice }, 10)),
        [0, 1, 2, 3, 5]
    );
}

#[test]
fn quebradas_marcam_a_palavra_do_erro() {
    let texto = "{\"a\":1}\n{\"preco\": 21,5}\n{a: 1}\n{\"b\":tru}\n{\"c\":1\n";
    let (a, inf) = abrir(texto);
    let parar = AtomicBool::new(false);
    let q = gerar(a.bytes(), &inf, &parar).unwrap().quebradas;
    let p = Pergunta::Quebradas {
        linhas: q.linhas.iter().map(|q| (q.linha, q.coluna)).collect(),
    };
    let r = prova(texto, &p, 10);
    let marcas: Vec<&str> = r.itens.iter().map(|i| i.marca.as_str()).collect();
    assert_eq!(marcas, ["21,5", "a", "tru", ""]);
    assert_eq!(
        (r.itens[0].antes.as_str(), r.itens[0].depois.as_str()),
        ("{\"preco\": ", "}")
    );
    assert_eq!(r.posicoes, [1, 2, 3, 4]);
}

#[test]
fn faixa_e_parte() {
    let texto = linhas((0..90).map(|i| json!({ "i": i })));
    let r = prova(&texto, &Pergunta::Faixa { ini: 80, fim: 200 }, 10);
    assert_eq!((r.total, r.itens.len(), r.itens[0].registro), (10, 10, 80));

    let texto = r#"{"meta":{"v":1,"nome":"x"},"itens":[1,[2],{"k":3}],"n":7}"#;
    let parte = |c: &str| prova(texto, &Pergunta::Parte { chave: c.into() }, 10);
    let meta = parte("meta");
    assert_eq!((meta.total, meta.onde), (2, Some((0, 8))));
    assert_eq!(meta.itens[1].chave.as_deref(), Some("nome"));
    assert_eq!(meta.itens[1].depois, "\"x\"");
    assert_eq!(
        (parte("itens").total, parte("n").total, parte("?").total),
        (3, 1, 0)
    );
}

#[test]
fn segredo_nao_sai_e_cancelar_para() {
    let chave = format!("sk-proj-{}", "Ab3dE6gH".repeat(5));
    let texto = linhas((0..60).map(|i| json!({"i": i, "token": chave})));
    let (_, inf) = abrir(&texto);
    let dir = tempfile::tempdir().unwrap();
    let caminho = dir.path().join("x.jsonl");
    std::fs::write(&caminho, &texto).unwrap();
    let a = ArquivoLinhas::abrir(&caminho).unwrap();
    let p = Pergunta::Tem {
        indice: indice(&texto, ".token"),
    };
    let r = provar(&a, &inf, &p, None, 10, &AtomicBool::new(false))
        .unwrap()
        .unwrap();
    assert_eq!(r.total, 60);
    assert!(!serde_json::to_string(&r).unwrap().contains(&chave));
    assert_eq!(
        provar(&a, &inf, &p, None, 10, &AtomicBool::new(true)),
        Ok(None)
    );
    assert!(
        provar(
            &a,
            &inf,
            &Pergunta::Tem { indice: 99 },
            None,
            10,
            &AtomicBool::new(false)
        )
        .is_err()
    );
}
