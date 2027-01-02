//! Capítulo de um formato: schema conferido registro a registro, contas refeitas à mão, segredo
//! fora da saída e prova restrita ao formato.

use std::sync::atomic::AtomicBool;

use nucleo::ArquivoLinhas;
use nucleo::capitulo::{Capitulo, Conferencia, gerar};
use nucleo::estrutura::{Entrada, Inferencia, inferir};
use nucleo::prova::{Pergunta, provar};
use nucleo::validar::validar;
use serde_json::{Value, json};

fn abrir(texto: &str) -> (ArquivoLinhas, Inferencia) {
    let a = ArquivoLinhas::estatico(Box::leak(texto.to_string().into_bytes().into_boxed_slice()));
    let inf = inferir(a.bytes(), &AtomicBool::new(false), |_| {});
    (a, inf)
}

fn capitulo(texto: &str, valor: &str) -> Capitulo {
    let (a, inf) = abrir(texto);
    gerar(&a, &inf, valor, &AtomicBool::new(false))
        .unwrap()
        .unwrap()
}

/// Dois formatos intercalados; `leitura` é todo terceiro registro.
fn registros() -> Vec<Value> {
    (0..1_500)
        .map(|i| match i % 3 {
            0 => json!({
                "tipo": "leitura", "id": i, "ok": i % 2 == 0,
                "temperatura": format!("{}.5", i % 40 - 5),
                "bateria": if i % 30 == 0 { Value::Null } else { json!(i % 100) },
                "local": {"sala": "a"},
            }),
            _ => json!({"tipo": "pedido", "id": i, "valor": 1.5, "itens": [1, 2]}),
        })
        .collect()
}

fn jsonl(vs: &[Value]) -> String {
    vs.iter().map(|v| format!("{v}\n")).collect()
}

#[test]
fn schema_do_formato_vale_para_ele_e_so_para_ele() {
    let vs = registros();
    for texto in [jsonl(&vs), serde_json::to_string_pretty(&vs).unwrap()] {
        let c = capitulo(&texto, "leitura");
        assert_eq!(c.registros, 500);
        let certo = Conferencia {
            passam: 500,
            ..Conferencia::default()
        };
        assert_eq!(c.conferencia, certo);
        // Por fora, com o validador do Exportar: o outro formato não passa.
        let parar = AtomicBool::new(false);
        let v = validar(
            jsonl(&vs).as_bytes(),
            Entrada::Jsonl,
            &c.codigo.schema,
            &parar,
            |_| {},
        )
        .unwrap();
        assert_eq!((v.passam, v.falham), (500, 1_000));
        assert!(c.codigo.zod.contains("export const Leitura = z.object({"));
        assert!(c.codigo.zod.contains("tipo: z.literal(\"leitura\")"));
        assert!(c.codigo.ts.starts_with("export type Leitura = {\n"));
        assert!(!c.codigo.zod.contains("itens"));
    }
}

#[test]
fn contas_batem_com_o_arquivo() {
    let c = capitulo(&jsonl(&registros()), "leitura");
    let campo = |n: &str| c.campos.iter().find(|x| x.caminho == n).unwrap();
    let t = campo(".temperatura");
    assert_eq!(t.extremos, Some(("-5.5".into(), "34.5".into())));
    assert!(t.exclusivo && t.regular);
    assert!(!campo(".id").exclusivo);
    assert!(campo(".id").inteiro);
    assert!(!campo(".bateria").regular);
    assert_eq!(campo(".bateria").extremos, Some(("1".into(), "99".into())));
    let ok = &campo(".ok").valores;
    assert_eq!(ok, &vec![("true".into(), 250), ("false".into(), 250)]);
    assert_eq!(campo(".local.sala").valores, vec![("\"a\"".into(), 500)]);
    // O próprio campo do formato não entra: é sempre o mesmo por definição.
    assert!(c.campos.iter().all(|x| x.caminho != ".tipo"));
    let n = &c.nulos.itens[0];
    assert_eq!((n.caminho.as_str(), n.n, n.de), (".bateria", 50, 500));
    assert_eq!(c.numeros_como_texto.itens[0].n, 500);
}

/// `indice` é o do arquivo todo, e a prova com `formato` conta só os registros dele.
#[test]
fn prova_do_capitulo_fica_no_formato() {
    let vs = registros();
    for texto in [jsonl(&vs), serde_json::to_string(&vs).unwrap()] {
        let (a, inf) = abrir(&texto);
        let parar = AtomicBool::new(false);
        let c = gerar(&a, &inf, "leitura", &parar).unwrap().unwrap();
        let id = c.campos.iter().find(|x| x.caminho == ".id").unwrap();
        assert_eq!(inf.resumo.caminhos()[id.indice].caminho, ".id");
        let p = Pergunta::Tem { indice: id.indice };
        let total = |f| provar(&a, &inf, &p, f, 50, &parar).unwrap().unwrap().total;
        assert_eq!((total(None), total(Some("leitura"))), (1_500, 500));
    }
}

#[test]
fn segredo_nao_sai_e_nome_ruim_vira_registro() {
    let chave = format!("sk_live_{}", "a1B2c3D4".repeat(4));
    let vs: Vec<Value> = (0..200)
        .map(|i| match i % 2 {
            0 => json!({"tipo": "2 medição", "token": chave, "n": i}),
            _ => json!({"tipo": "b", "x": 1}),
        })
        .collect();
    // Aberto do disco: a máscara só existe no arquivo, não no texto em memória.
    let dir = std::env::temp_dir().join(format!("jasao-capitulo-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let onde = dir.join("s.jsonl");
    std::fs::write(&onde, jsonl(&vs)).unwrap();
    let a = ArquivoLinhas::abrir(&onde).unwrap();
    let inf = inferir(a.bytes(), &AtomicBool::new(false), |_| {});
    let c = gerar(&a, &inf, "2 medição", &AtomicBool::new(false))
        .unwrap()
        .unwrap();
    std::fs::remove_dir_all(&dir).unwrap();
    assert_eq!(c.conferencia.passam, 100);
    assert_eq!(c.segredos.itens.len(), 1);
    assert!(c.campos.iter().all(|x| x.caminho != ".token"));
    assert!(!serde_json::to_string(&c).unwrap().contains(&chave[8..]));
    assert!(c.codigo.ts.starts_with("export type Registro ="));
}

#[test]
fn cancelado_sem_formato_e_formato_que_nao_existe() {
    let (a, inf) = abrir(&jsonl(&registros()));
    assert_eq!(gerar(&a, &inf, "leitura", &AtomicBool::new(true)), Ok(None));
    assert!(gerar(&a, &inf, "nada", &AtomicBool::new(false)).is_err());
    let (a, inf) = abrir("{\"a\":1}\n{\"a\":2}\n");
    assert!(gerar(&a, &inf, "x", &AtomicBool::new(false)).is_err());
}

/// O que a tela recebe de cada formato do exemplo; `capitulo.test.ts` escreve as frases daqui.
/// `ATUALIZAR_DOURADOS=1` regrava.
#[test]
fn dourados_da_vitrine() {
    let raiz = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let a = ArquivoLinhas::abrir(raiz.join("app/src-tauri/exemplos/vitrine.jsonl")).unwrap();
    let parar = AtomicBool::new(false);
    let inf = inferir(a.bytes(), &parar, |_| {});
    let r = nucleo::relatorio::gerar(a.bytes(), &inf, &parar).unwrap();
    let pasta = raiz.join("app/tests/dourados/capitulo");
    for f in &r.formatos {
        let c = gerar(&a, &inf, &f.valor, &parar).unwrap().unwrap();
        assert_eq!(c.registros, f.registros);
        let saida = serde_json::to_string_pretty(&c).unwrap() + "\n";
        let p = pasta.join(format!("{}.json", f.valor));
        if std::env::var_os("ATUALIZAR_DOURADOS").is_some() {
            std::fs::create_dir_all(&pasta).unwrap();
            std::fs::write(&p, &saida).unwrap();
        }
        assert_eq!(saida, std::fs::read_to_string(&p).unwrap(), "{}", f.valor);
    }
}
