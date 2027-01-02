//! Relatório: os números dos exemplos embutidos, cada regra com um arquivo inventado que a aciona
//! e um que não, e a recontagem ingênua (serde_json) de toda afirmação em arquivos sorteados.
//!
//! Os dourados ficam em `app/tests/dourados/relatorio`, onde o `relatorio.test.ts` confere as
//! frases. `ATUALIZAR_DOURADOS=1 cargo test -p nucleo --test relatorio` regrava.

use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use nucleo::estrutura::inferir;
use nucleo::relatorio::{Relatorio, gerar};
use proptest::prelude::*;
use serde_json::{Value, json};

fn rel(dados: &[u8]) -> Relatorio {
    let parar = AtomicBool::new(false);
    gerar(dados, &inferir(dados, &parar, |_| {}), &parar).unwrap()
}

fn jsonl(linhas: impl IntoIterator<Item = Value>) -> String {
    linhas.into_iter().map(|v| format!("{v}\n")).collect()
}

fn raiz(p: &str) -> PathBuf {
    [env!("CARGO_MANIFEST_DIR"), "..", p].iter().collect()
}

fn exemplo(nome: &str) -> Vec<u8> {
    std::fs::read(raiz("app/src-tauri/exemplos").join(nome)).unwrap()
}

/// Sorteio barato e repetível.
fn sorteio(semente: u64) -> impl FnMut(u64) -> u64 {
    let mut x = semente | 1;
    move |n| {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        (x >> 11) % n
    }
}

/// Refaz no arquivo cada conta que o relatório afirma.
fn recontar(dados: &[u8], r: &Relatorio) {
    let valores: Vec<Option<Value>> = if r.unidade == "linha" {
        String::from_utf8_lossy(dados)
            .lines()
            .map(|l| {
                serde_json::from_str(&l.replace("1e400", "1").replace(&"9".repeat(400), "9")).ok()
            })
            .collect()
    } else {
        match serde_json::from_slice(dados) {
            Ok(Value::Array(a)) => a.into_iter().map(Some).collect(),
            _ => return,
        }
    };
    assert_eq!(r.total, valores.len() as u64);
    let motivos: u64 = r.quebradas.motivos.iter().map(|m| m.1).sum();
    assert_eq!(motivos, r.quebradas.n);
    // Só caminhos simples (`.a.b`), que é o que estas regras acompanham.
    let em = |v: &Value, caminho: &str| -> Option<Value> {
        caminho[1..]
            .split('.')
            .try_fold(v.clone(), |v, k| v.get(k).cloned())
    };
    let contar = |ini: u64, fim: u64, caminho: &str, valor: &Value| -> u64 {
        valores[ini as usize..=fim as usize]
            .iter()
            .flatten()
            .filter(|v| em(v, caminho).as_ref() == Some(valor))
            .count() as u64
    };
    let ultima = r.total.saturating_sub(1);
    if let Some(campo) = &r.campo_formato {
        for f in &r.formatos {
            assert_eq!(
                contar(0, ultima, campo, &json!(f.valor)),
                f.registros,
                "{f:?}"
            );
        }
        for t in &r.trechos {
            let v = json!(t.formato);
            assert_eq!(
                contar(t.onde.faixa.ini, t.onde.faixa.fim, campo, &v),
                t.onde.n,
                "{t:?}"
            );
            assert_eq!(contar(0, ultima, campo, &v), t.onde.de, "{t:?}");
            assert!(t.onde.n * 2 > t.onde.faixa.fim - t.onde.faixa.ini, "{t:?}");
        }
    }
    for p in &r.problemas {
        let v: Value = serde_json::from_str(&p.valor).unwrap();
        assert_eq!(contar(0, ultima, &p.caminho, &v), p.n, "{p:?}");
        assert_eq!(contar(p.linha, p.linha, &p.caminho, &v), 1, "{p:?}");
        if p.linha > 0 {
            assert_eq!(contar(0, p.linha - 1, &p.caminho, &v), 0, "{p:?}");
        }
        if let Some(s) = p.sem {
            assert_eq!(contar(s.ini, s.fim, &p.caminho, &v), 0, "{p:?}");
        }
        if let Some(t) = &p.trecho {
            assert_eq!(
                contar(t.faixa.ini, t.faixa.fim, &p.caminho, &v),
                t.n,
                "{p:?}"
            );
            assert_eq!(t.de, p.n);
        }
        let eles = || {
            valores
                .iter()
                .flatten()
                .filter(|x| em(x, &p.caminho).as_ref() == Some(&v))
        };
        for j in &p.juntos {
            let w: Value = serde_json::from_str(&j.valor).unwrap();
            assert!(
                eles().all(|x| em(x, &j.caminho).as_ref() == Some(&w)),
                "{p:?}"
            );
        }
        if let Some(f) = &p.formato {
            let campo = r.campo_formato.as_deref().unwrap();
            assert!(eles().all(|x| em(x, campo) == Some(json!(f))), "{p:?}");
        }
    }
}

#[test]
fn vitrine() {
    let dados = exemplo("vitrine.jsonl");
    let r = rel(&dados);
    recontar(&dados, &r);
    assert_eq!(
        (r.total, r.registros, r.vazias, r.primeira_vazia),
        (1417, 1411, 1, Some(1256))
    );
    let q: Vec<_> = r
        .quebradas
        .linhas
        .iter()
        .map(|q| (q.linha + 1, q.motivo))
        .collect();
    assert_eq!(
        q,
        [
            (52, "virgula_sobrando"),
            (323, "aspas_simples"),
            (569, "virgula_decimal"),
            (815, "linha_truncada"),
            (1017, "comentario"),
        ]
    );
    let erro = &r.problemas[0];
    assert_eq!(
        (&*erro.caminho, &*erro.valor, erro.n),
        (".nivel", "\"erro\"", 54)
    );
    assert_eq!(erro.formato.as_deref(), Some("evento"));
    let juntos: Vec<_> = erro
        .juntos
        .iter()
        .map(|j| (&*j.caminho, &*j.valor))
        .collect();
    assert!(juntos.contains(&(".servico", "\"cobranca\"")), "{juntos:?}");
    assert!(juntos.contains(&(".erro.codigo", "501")), "{juntos:?}");
    let ts: Vec<_> = r.trechos.iter().map(|t| &*t.formato).collect();
    assert_eq!(ts, ["leitura", "mensagem"]);
    assert!(!serde_json::to_string(&r).unwrap().contains("sk-"));
}

#[test]
fn historia_vira_partes() {
    let r = rel(&exemplo("historia.json"));
    assert_eq!(r.partes.len(), 9);
    assert_eq!(r.partes[0].chave, "gramatica");
    assert_eq!(r.partes[0].bytes * 100 / r.partes[0].de, 26);
    assert_eq!(r.tipos_mistos.itens[0].caminho, ".armadilhas[].exemplo");
}

#[test]
fn arquivo_limpo_nao_inventa_achado() {
    let r = rel(jsonl(
        (0..500).map(|i| json!({"id": i, "nome": format!("n{i}"), "cor": (["a", "b"][i % 2])})),
    )
    .as_bytes());
    assert!(r.problemas.is_empty() && r.trechos.is_empty() && r.quebradas.n == 0);
    assert!(r.tipos_mistos.itens.is_empty() && r.quase_sempre.itens.is_empty());
    assert!(r.nulos.itens.is_empty() && r.segredos.itens.is_empty());
}

#[test]
fn ruido_nao_vira_concentracao() {
    // 200 arquivos embaralhados, em proporções e tamanhos diferentes: nenhum trecho, nenhum vão.
    for s in 0..200u64 {
        let mut d = sorteio(s * 7919 + 13);
        let (n, um_em) = (200 + s * 15, 2 + s % 30);
        let t = jsonl((0..n).map(|_| {
            if d(um_em) == 0 {
                json!({"tipo": "raro", "x": 1, "status": "error"})
            } else {
                json!({"tipo": "comum", "y": 1, "status": "ok"})
            }
        }));
        let r = rel(t.as_bytes());
        assert!(r.trechos.is_empty(), "semente {s}: {:?}", r.trechos);
        for p in &r.problemas {
            assert!(p.trecho.is_none() && p.sem.is_none(), "semente {s}: {p:?}");
        }
    }
}

#[test]
fn rajada_de_erros_e_achada_no_lugar() {
    let t = jsonl((0..2000).map(|i| {
        let ruim = (1200..1260).contains(&i) || i % 400 == 0;
        json!({"rota": format!("/r{}", i % 7), "status": if ruim { 503 } else { 200 }, "host": if ruim { "b" } else { ["a", "b", "c"][i % 3] }})
    }));
    let r = rel(t.as_bytes());
    recontar(t.as_bytes(), &r);
    let p = &r.problemas[0];
    assert_eq!((&*p.valor, p.n), ("503", 64));
    let c = p.trecho.as_ref().unwrap();
    assert!(c.faixa.ini >= 1180 && c.faixa.fim <= 1280, "{c:?}");
    assert_eq!(p.juntos[0].valor, "\"b\"");
    assert!(p.sem.is_some());
}

#[test]
fn codigo_quinhentos_de_produto_nao_e_problema() {
    let r = rel(jsonl(
        (0..100).map(|i| json!({"codigo": 500 + i % 20, "code": 503, "preco": 501})),
    )
    .as_bytes());
    assert!(r.problemas.is_empty(), "{:?}", r.problemas);
}

#[test]
fn o_mesmo_problema_dito_por_dois_campos_sai_uma_vez() {
    let r =
        rel(jsonl((0..100).map(
            |i| json!({"ok": i % 10 != 0, "nivel": if i % 10 == 0 { "error" } else { "info" }}),
        ))
        .as_bytes());
    assert_eq!(r.problemas.len(), 1);
}

#[test]
fn problema_em_campo_de_texto_livre_nao_conta() {
    let r = rel(jsonl(
        (0..300).map(|i| json!({"msg": if i == 7 { "error".into() } else { format!("m{i}") }})),
    )
    .as_bytes());
    assert!(r.problemas.is_empty());
}

#[test]
fn segredo_so_sai_como_caminho() {
    let t = jsonl(
        (0..60)
            .map(|i| json!({"token": (["abc-secreto", "def-secreto"][i % 2]), "ok": i % 4 != 0})),
    );
    let s = serde_json::to_string(&rel(t.as_bytes())).unwrap();
    assert!(s.contains(".token") && !s.contains("secreto"), "{s}");
}

#[test]
fn tipo_misto_quase_sempre_e_nulo() {
    let t = jsonl((0..200).map(|i| {
        let mut v = json!({"id": if i == 90 { json!("90") } else { json!(i) }, "peso": if i % 2 == 0 { json!(1) } else { json!(1.5) }, "fim": if i % 20 == 0 { Value::Null } else { json!(i) }, "a": {"b": 1}});
        if i == 33 {
            v.as_object_mut().unwrap().remove("a");
        }
        v
    }));
    let r = rel(t.as_bytes());
    // Inteiro com decimal não é mistura.
    assert_eq!(r.tipos_mistos.itens.len(), 1);
    assert_eq!(
        r.tipos_mistos.itens[0].tipos,
        [("numero", 199, Some(0)), ("texto", 1, Some(90))]
    );
    assert_eq!(
        (r.quase_sempre.itens[0].falta, r.quase_sempre.itens[0].de),
        (1, 200)
    );
    assert_eq!((r.nulos.itens[0].n, r.nulos.itens[0].de), (10, 200));
}

#[test]
fn campo_de_um_formato_nao_falta_nos_outros() {
    let t = jsonl((0..200).map(|i| match (i % 2, i) {
        (0, _) => json!({"tipo": "a", "x": 1}),
        (_, 51) => json!({"tipo": "b", "z": 1}),
        _ => json!({"tipo": "b", "y": 1, "z": 1}),
    }));
    let r = rel(t.as_bytes());
    let q = &r.quase_sempre.itens;
    assert_eq!(q.len(), 1);
    assert_eq!(
        (&*q[0].caminho, q[0].formato.as_deref(), q[0].falta, q[0].de),
        (".y", Some("b"), 1, 100)
    );
}

#[test]
fn lista_num_json_unico_conta_por_registro() {
    let v: Vec<Value> = (0..300)
        .map(|i| json!({"n": i, "status": if (100..140).contains(&i) { "failed" } else { "done" }}))
        .collect();
    for t in [
        serde_json::to_string(&v).unwrap(),
        serde_json::to_string_pretty(&v).unwrap(),
    ] {
        let r = rel(t.as_bytes());
        recontar(t.as_bytes(), &r);
        assert_eq!((r.unidade, r.total), ("registro", 300));
        let c = r.problemas[0].trecho.as_ref().unwrap();
        assert!(c.faixa.ini >= 95 && c.faixa.fim <= 145, "{c:?}");
        assert!(r.partes.is_empty());
    }
}

#[test]
fn json_unico_quebrado_diz_onde() {
    let r = rel(b"\xef\xbb\xbf{\n  \"a\": 1,\n  \"b\": 21,5\n}\n");
    assert_eq!(r.quebradas.n, 1);
    let q = &r.quebradas.linhas[0];
    assert_eq!((q.linha, q.coluna, q.motivo), (2, 10, "virgula_decimal"));
}

#[test]
fn lista_que_quebra_no_meio_conta_o_que_leu() {
    let r = rel(b"[{\"a\":1},\n{\"a\":2},\n{\"a\" 3},\n{\"a\":4}]");
    assert_eq!((r.unidade, r.registros, r.quebradas.n), ("registro", 2, 1));
    let q = &r.quebradas.linhas[0];
    assert_eq!((q.linha, q.motivo), (2, "falta_dois_pontos"));
}

#[test]
fn erro_em_registro_largo_nao_some_atras_dos_numeros() {
    let t = jsonl((0..300).map(|i| {
        let mut v: serde_json::Map<_, _> =
            (0..200).map(|j| (format!("c{j}"), json!(i * j))).collect();
        v.insert(
            "status".into(),
            json!(if i % 50 == 0 { "error" } else { "ok" }),
        );
        v.into()
    }));
    assert_eq!(rel(t.as_bytes()).problemas[0].n, 6);
}

#[test]
fn bordas() {
    for t in [
        "",
        "\n",
        "   \n\n",
        "1",
        "null\n",
        "[]",
        "{}",
        "[1,2]",
        "{\n",
        "]",
        "\"x\"\n\"x\"\n",
        "\u{feff}",
        "\u{feff}{\"a\":1}\r\n{\"a\":2}\r\n",
    ] {
        let r = rel(t.as_bytes());
        assert!(r.problemas.is_empty() && r.trechos.is_empty(), "{t:?}");
    }
    // Fundo demais para a estrutura: conta como quebrada e diz por quê.
    let fundo = format!("{}1{}\n{{\"a\":1}}\n", "[".repeat(200), "]".repeat(200));
    let r = rel(fundo.as_bytes());
    assert_eq!(
        (r.quebradas.n, r.quebradas.linhas[0].motivo),
        (1, "aninhamento")
    );
}

#[test]
fn tudo_quebrado_guarda_poucas_e_conta_todas() {
    let r = rel("{'a': 1}\n".repeat(5000).as_bytes());
    assert_eq!((r.quebradas.n, r.quebradas.linhas.len()), (5000, 50));
    assert_eq!(r.quebradas.motivos, [("aspas_simples", 5000)]);
    assert_eq!(r.quebradas.linhas[49].linha, 49);
}

#[test]
fn cancelado_nao_devolve_relatorio() {
    let d = jsonl((0..100).map(|i| json!({"a": i})));
    let inf = inferir(d.as_bytes(), &AtomicBool::new(false), |_| {});
    assert!(gerar(d.as_bytes(), &inf, &AtomicBool::new(true)).is_none());
}

#[test]
fn varios_blocos_dao_o_mesmo_que_a_recontagem() {
    // ~6 MB: passa por vários blocos em paralelo.
    let mut d = sorteio(99);
    let t = jsonl((0..40_000).map(|i| {
        let ruim = (21_000..22_000).contains(&i) && d(3) == 0;
        json!({"tipo": if i < 30_000 { "a" } else { ["a", "b"][d(2) as usize] }, if i % 2 == 0 { "x" } else { "x2" }: "·".repeat(50), "nivel": if ruim { "error" } else { "info" }, "zona": if ruim { 9 } else { d(9) }})
    }));
    let r = rel(t.as_bytes());
    recontar(t.as_bytes(), &r);
    let p = &r.problemas[0];
    assert!(p.trecho.is_some() && p.sem.is_some());
    assert_eq!(p.juntos[0].valor, "9");
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(128))]
    #[test]
    fn toda_afirmacao_resiste_a_recontagem(
        semente in any::<u64>(), n in 1u64..900, ini in 0u64..900, tam in 0u64..300, quebrar in 0u64..40, lista in any::<bool>()
    ) {
        let mut d = sorteio(semente);
        let vs: Vec<Value> = (0..n).map(|i| {
            let dentro = (ini..ini + tam).contains(&i);
            let tipo = if dentro && d(4) > 0 { "a" } else { ["a", "b", "c"][d(3) as usize] };
            let nivel = if d(if dentro { 3 } else { 50 }) == 0 { "erro" } else { "info" };
            let mut v = json!({"tipo": tipo, "nivel": nivel, "ok": nivel != "erro" || d(2) == 0, "status": 200 + 100 * d(4), "svc": d(3)});
            v[["xa", "xb", "xc"][(tipo.as_bytes()[0] - b'a') as usize]] = json!({"k": d(2)});
            v
        }).collect();
        let t = if lista {
            serde_json::to_string(&vs).unwrap()
        } else {
            vs.iter().map(|v| if quebrar > 0 && d(quebrar) == 0 { "{oops\n".into() } else { format!("{v}\n") }).collect()
        };
        recontar(t.as_bytes(), &rel(t.as_bytes()));
    }

    #[test]
    fn bytes_quaisquer_nao_derrubam(b in prop::collection::vec(prop::sample::select(b"{}[]\",:\n\\ 1-e.tnua\xff".to_vec()), 0..120)) {
        let r = rel(&b);
        prop_assert!(r.quebradas.linhas.len() <= 50);
    }
}

/// O que o teste das frases lê.
#[test]
fn dourados() {
    let pasta = raiz("app/tests/dourados/relatorio");
    let rajada = jsonl((0..2000).map(|i| {
        let ruim = (1200..1260).contains(&i);
        json!({"rota": format!("/r{}", i % 7), "status": if ruim { 503 } else { 200 }, "host": if ruim { "b" } else { ["a", "b", "c"][i % 3] }})
    }));
    let limpo = jsonl((0..500).map(|i| json!({"id": i, "nome": format!("n{i}")})));
    let casos: [(&str, Vec<u8>); 9] = [
        ("vitrine", exemplo("vitrine.jsonl")),
        ("historia", exemplo("historia.json")),
        ("rajada", rajada.into_bytes()),
        ("limpo", limpo.into_bytes()),
        ("vazio", Vec::new()),
        (
            "todos-erro",
            jsonl((0..80).map(|_| json!({"level": "error", "svc": "a"}))).into_bytes(),
        ),
        (
            "lista-quebrada",
            b"[{\"a\":1},\n{\"a\":2},\n{\"a\" 3}]".to_vec(),
        ),
        (
            "json-quebrado",
            b"{\n  \"a\": 1,\n  \"b\": 21,5\n}\n".to_vec(),
        ),
        ("tudo-quebrado", "{'a': 1}\n".repeat(5000).into_bytes()),
    ];
    for (nome, dados) in casos {
        let saida = serde_json::to_string_pretty(&rel(&dados)).unwrap() + "\n";
        let p = pasta.join(format!("{nome}.json"));
        if std::env::var_os("ATUALIZAR_DOURADOS").is_some() {
            std::fs::create_dir_all(&pasta).unwrap();
            std::fs::write(&p, &saida).unwrap();
        }
        assert_eq!(saida, std::fs::read_to_string(&p).unwrap(), "{nome}");
    }
}
