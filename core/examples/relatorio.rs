//! Achados do relatório de um arquivo, em JSON: `cargo run -p nucleo --release --example relatorio -- x.jsonl`.
//! Com um segundo argumento, o capítulo desse formato.
use std::sync::atomic::AtomicBool;
use std::time::Instant;

fn main() {
    let caminho = std::env::args().nth(1).expect("uso: relatorio <arquivo>");
    let arquivo = nucleo::ArquivoLinhas::abrir(&caminho).expect("não abriu");
    let parar = AtomicBool::new(false);
    let t = Instant::now();
    let inf = nucleo::estrutura::inferir(arquivo.bytes(), &parar, |_| {});
    let inferencia = t.elapsed();
    let t = Instant::now();
    let r = nucleo::relatorio::gerar(arquivo.bytes(), &inf, &parar).expect("cancelado");
    eprintln!("inferência {inferencia:?}, relatório {:?}", t.elapsed());
    if let Some(f) = std::env::args().nth(2) {
        let t = Instant::now();
        let c = nucleo::capitulo::gerar(&arquivo, &inf, &f, &parar).unwrap();
        eprintln!("capítulo {:?}", t.elapsed());
        println!("{}", serde_json::to_string_pretty(&c).unwrap());
        return;
    }
    println!("{}", serde_json::to_string_pretty(&r).unwrap());
}
