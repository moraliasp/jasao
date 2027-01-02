//! Coluna de solo: uma marca por registro (variante do discriminador, inválida ou vazia), somada
//! em K faixas para desenhar. Num JSON único, o tamanho de cada parte do topo (`partes`).
//!
//! As marcas chegam em duas passadas sobre o mesmo vetor: `resumo::varrer` marca as inválidas
//! e as vazias, e `colorir` pinta as variantes depois da inferência (`estrutura`).

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering::Relaxed};

use rayon::prelude::*;
use serde::Serialize;

use crate::ArquivoLinhas;
use crate::estrutura::Discriminador;

/// Válido sem cor (ainda sem a 2ª passada, sem discriminador ou registro que não é objeto).
pub const NEUTRO: u8 = 0;
/// Variantes com cor própria: 1..=CORES, da mais frequente para a menos.
pub const CORES: u8 = 4;
/// As variantes além das `CORES` primeiras.
pub const OUTROS: u8 = CORES + 1;
/// Linha só de espaço: não é registro nem erro.
pub const VAZIA: u8 = u8::MAX - 1;
pub const INVALIDA: u8 = u8::MAX;

/// Linhas por tarefa da 2ª passada.
const BLOCO: usize = 4_096;

/// Uma marca por registro, todas `NEUTRO`.
pub fn marcas(n: usize) -> Box<[AtomicU8]> {
    (0..n).map(|_| AtomicU8::new(NEUTRO)).collect()
}

/// O discriminador que cobre mais registros; no empate, o primeiro.
pub fn escolher(ds: &[Discriminador]) -> Option<&Discriminador> {
    let cobre = |d: &Discriminador| d.variantes.iter().map(|v| v.registros.n).sum::<u64>();
    ds.iter().rev().max_by_key(|d| cobre(d))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Legenda {
    /// Como o `estrutura` escreve (`.tipo`, `.["a b"]`).
    pub campo: String,
    /// As `CORES` mais frequentes, na ordem das cores: (valor como está no arquivo, registros).
    pub variantes: Vec<(String, u64)>,
    /// Registros das demais variantes.
    pub outros: u64,
}

/// Cor por frequência e depois por valor: o mesmo arquivo abre sempre igual.
pub fn legenda(d: &Discriminador) -> Legenda {
    let mut vs: Vec<(String, u64)> = d
        .variantes
        .iter()
        .map(|v| (v.valor.clone(), v.registros.n))
        .collect();
    vs.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let outros = vs.iter().skip(CORES as usize).map(|v| v.1).sum();
    vs.truncate(CORES as usize);
    Legenda {
        campo: d.campo.clone(),
        variantes: vs,
        outros,
    }
}

/// Chave crua do topo a partir do `campo` do `estrutura` (`.x` ou `.["…"]` com escapes).
fn chave(campo: &str) -> Option<String> {
    match campo
        .strip_prefix(".[\"")
        .and_then(|c| c.strip_suffix("\"]"))
    {
        Some(cru) => sonic_rs::from_str(&format!("\"{cru}\"")).ok(),
        None => campo.strip_prefix('.').map(str::to_owned),
    }
}

/// 2ª passada: pinta cada registro válido com a cor da sua variante (as que ficam fora da
/// `legenda` viram `OUTROS`). Devolve `false` se cancelada.
pub fn colorir(
    arquivo: &ArquivoLinhas,
    d: &Discriminador,
    marcas: &[AtomicU8],
    cancelar: &AtomicBool,
) -> bool {
    let legenda = legenda(d);
    let Some(chave) = chave(&d.campo) else {
        return true;
    };
    let cor = |valor: &[u8]| -> u8 {
        match legenda
            .variantes
            .iter()
            .position(|v| v.0.as_bytes() == valor)
        {
            Some(i) => i as u8 + 1,
            None if d.variantes.iter().any(|v| v.valor.as_bytes() == valor) => OUTROS,
            None => NEUTRO,
        }
    };
    let blocos = arquivo.linhas().div_ceil(BLOCO);
    (0..blocos).into_par_iter().for_each(|b| {
        if cancelar.load(Relaxed) {
            return;
        }
        for (i, linha) in arquivo.janela(b * BLOCO, BLOCO).into_iter().enumerate() {
            let m = &marcas[b * BLOCO + i];
            if m.load(Relaxed) >= VAZIA {
                continue;
            }
            // `as_raw_str` vem com as aspas; a legenda guarda o texto sem elas.
            if let Ok(v) = sonic_rs::get(linha, [chave.as_str()])
                && let Some(t) = v
                    .as_raw_str()
                    .strip_prefix('"')
                    .and_then(|t| t.strip_suffix('"'))
            {
                m.store(cor(t.as_bytes()), Relaxed);
            }
        }
    });
    !cancelar.load(Relaxed)
}

/// A coluna em `k` faixas iguais (menos, se houver menos registros).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Camadas {
    /// Registros de cada cor na faixa, de `NEUTRO` a `OUTROS`.
    pub faixas: Vec<[u32; OUTROS as usize + 1]>,
    /// Faixas com inválidas: (faixa, quantas, primeiro registro inválido).
    pub invalidas: Vec<(usize, usize, usize)>,
    /// Faixas com linhas vazias, no mesmo formato.
    pub vazias: Vec<(usize, usize, usize)>,
}

pub fn camadas(marcas: &[AtomicU8], k: usize) -> Camadas {
    let n = marcas.len();
    let k = k.min(n);
    let mut saida = Camadas {
        faixas: Vec::with_capacity(k),
        invalidas: Vec::new(),
        vazias: Vec::new(),
    };
    for b in 0..k {
        let (ini, fim) = (b * n / k, (b + 1) * n / k);
        let mut conta = [0u32; OUTROS as usize + 1];
        let (mut ruins, mut brancas) = ((0, 0), (0, 0));
        for (r, m) in marcas[ini..fim].iter().enumerate() {
            let fora = match m.load(Relaxed) {
                INVALIDA => &mut ruins,
                VAZIA => &mut brancas,
                c => {
                    conta[c as usize] += 1;
                    continue;
                }
            };
            if fora.0 == 0 {
                fora.1 = ini + r;
            }
            fora.0 += 1;
        }
        saida.faixas.push(conta);
        for (lista, (quantas, primeira)) in
            [(&mut saida.invalidas, ruins), (&mut saida.vazias, brancas)]
        {
            if quantas > 0 {
                lista.push((b, quantas, primeira));
            }
        }
    }
    saida
}

/// Parte do topo de um JSON único, na ordem do arquivo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Parte {
    /// A chave (objeto) ou o intervalo de itens (lista, `0–99`); `None` no grupo de chaves pequenas.
    pub nome: Option<String>,
    /// Chaves ou itens reunidos aqui.
    pub n: u64,
    /// Onde começa o primeiro valor: a linha do arquivo e o byte dentro dela (ver `revelar`).
    pub linha: u64,
    pub byte: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Partes {
    pub partes: Vec<Parte>,
    /// O JSON quebrou no meio: bytes do último valor lido até o fim do arquivo.
    pub resto: u64,
}

/// Chave com menos que 1/`PEQUENA` do arquivo não ganha camada própria.
const PEQUENA: u64 = 25;
/// Uma lista vira cerca de `GRUPOS` camadas de itens vizinhos, de tamanho parecido.
const GRUPOS: u64 = 8;
const NOME_MAX: usize = 80;

/// Reparte um JSON único pelo tamanho das partes do topo. Uma leitura só, sem guardar os itens:
/// o resultado tem no máximo umas 50 partes, seja qual for o arquivo. `None` se cancelada.
pub fn partes(arquivo: &ArquivoLinhas, cancelar: &AtomicBool) -> Option<Partes> {
    let dados = arquivo.bytes();
    let total = dados.len() as u64;
    let corpo = dados.strip_prefix(b"\xef\xbb\xbf").unwrap_or(dados);
    let inicio = corpo.iter().find(|c| !c.is_ascii_whitespace()).copied();
    let mut saida = Partes::default();
    let mut fim = 0;
    let mut quebrou = false;
    // `as_raw_str` é um pedaço de `dados`: a posição sai do endereço.
    let onde = |cru: &str| (cru.as_ptr() as usize).saturating_sub(dados.as_ptr() as usize) as u64;
    let ps = &mut saida.partes;
    match inicio {
        Some(b'{') => {
            for r in sonic_rs::to_object_iter(corpo) {
                if cancelar.load(Relaxed) {
                    return None;
                }
                let Ok((chave, v)) = r else {
                    quebrou = true;
                    break;
                };
                let cru = v.as_raw_str();
                let (byte, bytes) = (onde(cru), cru.len() as u64);
                fim = byte + bytes;
                let grande = bytes * PEQUENA >= total;
                match ps.last_mut().filter(|p| !grande && p.nome.is_none()) {
                    Some(p) => {
                        p.n += 1;
                        p.bytes += bytes;
                    }
                    None => ps.push(Parte {
                        nome: grande.then(|| chave.chars().take(NOME_MAX).collect()),
                        n: 1,
                        linha: 0,
                        byte,
                        bytes,
                    }),
                }
            }
        }
        Some(b'[') => {
            let mut i = 0u64;
            for r in sonic_rs::to_array_iter(corpo) {
                if cancelar.load(Relaxed) {
                    return None;
                }
                let Ok(v) = r else {
                    quebrou = true;
                    break;
                };
                let cru = v.as_raw_str();
                let (byte, bytes) = (onde(cru), cru.len() as u64);
                fim = byte + bytes;
                match ps.last_mut().filter(|p| p.bytes * GRUPOS < total) {
                    Some(p) => {
                        p.n += 1;
                        p.bytes += bytes;
                    }
                    None => ps.push(Parte {
                        nome: None,
                        n: 1,
                        linha: 0,
                        byte,
                        bytes,
                    }),
                }
                i += 1;
            }
            let mut de = 0;
            for p in ps.iter_mut() {
                let ate = de + p.n - 1;
                p.nome = Some(if p.n == 1 {
                    de.to_string()
                } else {
                    format!("{de}–{ate}")
                });
                de = ate + 1;
            }
            debug_assert_eq!(de, i);
        }
        _ => {}
    }
    if quebrou {
        saida.resto = total - fim;
    }
    for p in &mut saida.partes {
        if let Some((linha, inicio)) = arquivo.linha_do_byte(p.byte as usize) {
            p.linha = linha as u64;
            p.byte -= inicio as u64;
        }
    }
    Some(saida)
}

/// Marcas de `quantidade` registros a partir de `inicio` (o ponto de cor ao lado de cada um).
pub fn janela(marcas: &[AtomicU8], inicio: usize, quantidade: usize) -> Vec<u8> {
    let fim = inicio.saturating_add(quantidade).min(marcas.len());
    marcas
        .get(inicio..fim)
        .unwrap_or_default()
        .iter()
        .map(|m| m.load(Relaxed))
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::estrutura;
    use crate::resumo;

    fn arquivo(conteudo: &[u8]) -> ArquivoLinhas {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        std::io::Write::write_all(&mut f, conteudo).unwrap();
        ArquivoLinhas::abrir(f.path()).unwrap()
    }

    /// As duas passadas como o app faz: inválidas, inferência, cor.
    fn regua(dados: &[u8]) -> (Option<Legenda>, Box<[AtomicU8]>) {
        let a = arquivo(dados);
        let nao = AtomicBool::new(false);
        let m = marcas(a.linhas());
        resumo::varrer(&a, &nao, &m, |_| {});
        let inf = estrutura::inferir(a.bytes(), &nao, |_| {});
        let ds = inf.resumo.discriminadores();
        let Some(d) = escolher(&ds) else {
            return (None, m);
        };
        assert!(colorir(&a, d, &m, &nao));
        (Some(legenda(d)), m)
    }

    fn dados() -> Vec<u8> {
        // 6 tipos (frequências 6, 5, 4, 3, 2, 1), uma inválida e uma vazia.
        let mut d = Vec::new();
        for (tipo, n) in [("f", 1), ("e", 2), ("d", 3), ("c", 4), ("b", 5), ("a", 6)] {
            for i in 0..n {
                d.extend_from_slice(format!("{{\"tipo\":\"{tipo}\",\"{tipo}\":{i}}}\n").as_bytes());
            }
        }
        d.extend_from_slice(b"{\"tipo\":tru}\n\n");
        d
    }

    #[test]
    fn legenda_por_frequencia_e_marcas_por_registro() {
        let (l, m) = regua(&dados());
        let l = l.expect("discriminador");
        assert_eq!(l.campo, ".tipo");
        let nomes: Vec<&str> = l.variantes.iter().map(|v| v.0.as_str()).collect();
        assert_eq!(nomes, ["a", "b", "c", "d"]);
        assert_eq!(l.outros, 3);
        let todas = janela(&m, 0, usize::MAX);
        assert_eq!(todas.len(), 23);
        assert_eq!(&todas[..3], &[OUTROS, OUTROS, OUTROS]); // f, e, e
        assert_eq!(todas[3], 4); // primeiro d
        assert_eq!(todas[20], 1); // último a
        assert_eq!(&todas[21..], &[INVALIDA, VAZIA]);
    }

    #[test]
    fn camadas_com_a_mistura_de_cada_faixa() {
        let (_, m) = regua(&dados());
        let c = camadas(&m, 2);
        // 0..11: f e e e (outros), d d d, c c c c, b; 11..23: b b b b, a a a a a a, inválida, vazia.
        assert_eq!(c.faixas, [[0, 0, 1, 4, 3, 3], [0, 6, 4, 0, 0, 0]]);
        assert_eq!(c.invalidas, [(1, 1, 21)]);
        assert_eq!(c.vazias, [(1, 1, 22)]);
        assert_eq!(camadas(&m, 1000).faixas.len(), 23);
        assert!(camadas(&[], 10).faixas.is_empty());
    }

    fn repartir(d: &str) -> Partes {
        partes(&arquivo(d.as_bytes()), &AtomicBool::new(false)).unwrap()
    }

    #[test]
    fn partes_do_objeto_na_ordem_do_arquivo() {
        let d = format!(
            "\u{feff}{{\"v\":1,\"w\":2, \"grande\": [{}1],\n\"x\":3,\"texto\":\"{}\"}}",
            "1,".repeat(100),
            "é".repeat(50)
        );
        let p = repartir(&d);
        let nomes: Vec<_> = p.partes.iter().map(|p| (p.nome.as_deref(), p.n)).collect();
        assert_eq!(
            nomes,
            [
                (None, 2),
                (Some("grande"), 1),
                (None, 1),
                (Some("texto"), 1)
            ]
        );
        assert_eq!(p.resto, 0);
        let a = arquivo(d.as_bytes());
        for (i, linha, c) in [(0, 0, b'1'), (1, 0, b'['), (2, 1, b'3'), (3, 1, b'"')] {
            let onde = &p.partes[i];
            assert_eq!(onde.linha, linha);
            assert_eq!(a.linha_crua(linha as usize)[onde.byte as usize], c);
        }
        assert_eq!(p.partes[1].bytes, 203);
    }

    #[test]
    fn a_parte_abre_o_valor_na_arvore() {
        let abrir = |d: String| {
            let a = arquivo(d.as_bytes());
            let p = partes(&a, &AtomicBool::new(false))
                .unwrap()
                .partes
                .remove(1);
            crate::Arvore::new(a).revelar(p.linha as usize, p.byte as usize)
        };
        for bom in ["", "\u{feff}"] {
            // Numa linha: 0 é o documento, 1 é `a`, 2 é `b`.
            let d = format!("{bom}{{\"a\": [1, 2, 3], \"b\": {{\"c\": 1}}}}\n");
            assert_eq!(abrir(d), Some(2), "{bom:?}");
            // Em várias, a árvore mostra linha a linha: vai para a linha de `b`.
            let d = format!("{bom}{{\n  \"a\": [1, 2, 3],\n  \"b\": {{\"c\": 1}}\n}}\n");
            assert_eq!(abrir(d), Some(2), "{bom:?}");
        }
    }

    #[test]
    fn partes_da_lista_em_grupos_de_itens() {
        let itens: Vec<String> = (0..1000).map(|i| format!("{{\"i\":{i}}}")).collect();
        let p = repartir(&format!("[{}]", itens.join(","))).partes;
        assert!((7..=9).contains(&p.len()), "{}", p.len());
        assert!(p[0].nome.as_deref().unwrap().starts_with("0–"));
        assert!(p.last().unwrap().nome.as_deref().unwrap().ends_with("999"));
        assert_eq!(p.iter().map(|p| p.n).sum::<u64>(), 1000);
    }

    #[test]
    fn partes_de_json_quebrado_vazio_e_valor_solto() {
        let p = repartir("{\"a\":[1,2,3],\"b\":[1,2");
        assert_eq!(p.partes.len(), 1);
        assert_eq!(p.resto, 9);
        for d in ["", "  ", "42", "{}", "[]"] {
            assert_eq!(repartir(d), Partes::default(), "{d:?}");
        }
        assert_eq!(partes(&arquivo(b"[1]"), &AtomicBool::new(true)), None);
    }

    #[test]
    fn sem_discriminador_fica_neutra() {
        let (l, m) = regua(b"{\"a\":1}\n{\"a\":2}\n{\"a\":}\n");
        assert_eq!(l, None);
        assert_eq!(janela(&m, 0, 9), [NEUTRO, NEUTRO, INVALIDA]);
    }

    #[test]
    fn chave_do_campo() {
        assert_eq!(chave(".tipo").as_deref(), Some("tipo"));
        assert_eq!(chave(".[\"a b\"]").as_deref(), Some("a b"));
        assert_eq!(chave(".[\"a\\\"b\"]").as_deref(), Some("a\"b"));
    }
}
