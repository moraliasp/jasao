//! Teto de memória do processo, para a consulta jq (achado: `[range(1e9)]|length` passava de
//! 8 GB). `Contador` é um alocador global que conta o heap vivo; com `limitar`, alocação que
//! passaria do teto é recusada, o Rust aborta o processo ("memory allocation of N bytes failed")
//! e quem o criou vê a falha. Só o heap conta: o arquivo mapeado (mmap) fica de fora.
//! Portátil (sem `setrlimit`: no macOS `RLIMIT_AS` não vale e contaria o mmap do arquivo).
//! Quem usa declara `#[global_allocator] static A: nucleo::memoria::Contador = Contador;`.

use std::alloc::{GlobalAlloc, Layout, System};
use std::io::Write;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};

/// Escrito no stderr ao recusar a 1ª alocação: o pai reconhece a falha por ele.
pub const MARCA: &str = "jasao: passou do teto de memória da consulta";

static USADO: AtomicUsize = AtomicUsize::new(0);
static TETO: AtomicUsize = AtomicUsize::new(usize::MAX);
static AVISOU: AtomicBool = AtomicBool::new(false);

pub struct Contador;

/// Liga o teto (bytes de heap vivo) para o resto do processo. Só daqui em diante o heap é
/// contado: o que foi alocado antes não entra (é pouco: quem limita chama logo ao começar).
pub fn limitar(bytes: usize) {
    TETO.store(bytes, Relaxed);
}

/// Sem teto não se conta nada: o `fetch_add` num atômico só, em toda alocação de toda thread,
/// disputava a mesma linha de cache e deixava a estrutura de 1 GB ~2× mais lenta (18 threads;
/// docs/revisao/performance.md). Ler o `TETO` não disputa (ninguém escreve nele).
fn contando() -> bool {
    TETO.load(Relaxed) != usize::MAX
}

/// Bytes que cada thread pega do `USADO` de uma vez. Com 16+ threads do jq alocando valores,
/// um `fetch_add` por alocação disputava a mesma linha de cache; com o lote, a thread só toca o
/// atômico a cada `LOTE` bytes. O teto fica frouxo em até 2 × `LOTE` por thread (MB num teto de GB).
const LOTE: usize = 256 << 10;

thread_local! {
    /// Bytes já somados ao `USADO` e ainda não usados por esta thread. `const` e sem `Drop`:
    /// não aloca nem registra destrutor, então dá para usar de dentro do alocador.
    static CREDITO: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Devolve `n` bytes ao contador sem passar de zero: o que foi alocado antes de `limitar` e
/// liberado depois não foi somado.
fn devolver(n: usize) {
    let _ = USADO.try_update(Relaxed, Relaxed, |u| Some(u.saturating_sub(n)));
}

/// Libera `n` bytes no crédito da thread; o que passa de 2 × `LOTE` volta ao `USADO`.
fn liberar(n: usize) {
    let sobra = CREDITO.try_with(|c| {
        let total = c.get().saturating_add(n);
        let sobra = total.saturating_sub(2 * LOTE);
        c.set(total - sobra);
        sobra
    });
    match sobra {
        Ok(0) => {}
        Ok(s) => devolver(s),
        // Thread encerrando: direto no atômico.
        Err(_) => devolver(n),
    }
}

fn reservar(n: usize) -> bool {
    if !contando() {
        return true;
    }
    let pago = CREDITO.try_with(|c| match c.get().checked_sub(n) {
        Some(resto) => {
            c.set(resto);
            true
        }
        None => false,
    });
    if pago == Ok(true) {
        return true;
    }
    // Sem crédito: pega `n` mais um lote de uma vez (ou só `n`, se a thread está encerrando).
    let pedido = if pago.is_ok() {
        n.saturating_add(LOTE)
    } else {
        n
    };
    let antes = USADO.fetch_add(pedido, Relaxed);
    if antes.saturating_add(pedido) <= TETO.load(Relaxed) {
        let _ = CREDITO.try_with(|c| c.set(c.get() + (pedido - n)));
        return true;
    }
    USADO.fetch_sub(pedido, Relaxed);
    if !AVISOU.swap(true, Relaxed) {
        avisar();
    }
    false
}

/// Escreve a MARCA direto no fd 2: sem alocar e sem o lock de `io::stderr()`, que outra thread
/// pode estar segurando (a CLI trava o stderr enquanto consulta; pegá-lo aqui seria deadlock).
#[cfg(unix)]
fn avisar() {
    use std::os::fd::FromRawFd;
    // SAFETY: o fd 2 é do processo e o `ManuallyDrop` não o fecha.
    let mut fd = std::mem::ManuallyDrop::new(unsafe { std::fs::File::from_raw_fd(2) });
    let _ = fd.write_all(MARCA.as_bytes());
    let _ = fd.write_all(b"\n");
}

#[cfg(not(unix))]
fn avisar() {
    let _ = std::io::stderr().write_all(MARCA.as_bytes());
    let _ = std::io::stderr().write_all(b"\n");
}

// SAFETY: repassa ao `System` com o mesmo `Layout`; só conta os bytes e recusa (ponteiro nulo,
// que o contrato permite) quando passaria do teto.
unsafe impl GlobalAlloc for Contador {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if !reservar(l.size()) {
            return std::ptr::null_mut();
        }
        let p = unsafe { System.alloc(l) };
        if p.is_null() && contando() {
            liberar(l.size());
        }
        p
    }

    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        if !reservar(l.size()) {
            return std::ptr::null_mut();
        }
        let p = unsafe { System.alloc_zeroed(l) };
        if p.is_null() && contando() {
            liberar(l.size());
        }
        p
    }

    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        unsafe { System.dealloc(p, l) };
        if contando() {
            liberar(l.size());
        }
    }

    unsafe fn realloc(&self, p: *mut u8, l: Layout, novo: usize) -> *mut u8 {
        let velho = l.size();
        if novo > velho && !reservar(novo - velho) {
            return std::ptr::null_mut();
        }
        let q = unsafe { System.realloc(p, l, novo) };
        if contando() {
            match q.is_null() {
                true if novo > velho => liberar(novo - velho),
                false if novo < velho => liberar(velho - novo),
                _ => {}
            }
        }
        q
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    // O binário de teste do núcleo não usa o `Contador` como alocador global: só este teste
    // mexe em `USADO`/`TETO`.
    #[test]
    fn alocado_antes_de_limitar_e_liberado_depois_nao_passa_de_zero() {
        let l = Layout::from_size_align(4096, 8).unwrap();
        // SAFETY: `l` tem tamanho não nulo; o ponteiro volta ao mesmo alocador com o mesmo `l`.
        let p = unsafe { Contador.alloc(l) };
        assert!(!p.is_null());
        assert_eq!(USADO.load(Relaxed), 0, "sem teto não se conta");
        limitar(1 << 20);
        let q = unsafe { Contador.alloc(Layout::from_size_align(100, 8).unwrap()) };
        assert_eq!(USADO.load(Relaxed), 100 + LOTE, "pega um lote de crédito");
        unsafe { Contador.dealloc(p, l) };
        // O crédito passa de 2 × LOTE só com liberações grandes; libera direto e confere o piso.
        devolver(usize::MAX);
        // Com `fetch_sub` sem saturar, daria a volta e toda alocação seguinte seria recusada.
        assert_eq!(USADO.load(Relaxed), 0);
        let r = unsafe { Contador.alloc(Layout::from_size_align(100, 8).unwrap()) };
        assert!(!r.is_null(), "o contador não pode ter dado a volta");
        unsafe {
            Contador.dealloc(q, Layout::from_size_align(100, 8).unwrap());
            Contador.dealloc(r, Layout::from_size_align(100, 8).unwrap());
        }
        TETO.store(usize::MAX, Relaxed);
    }
}
