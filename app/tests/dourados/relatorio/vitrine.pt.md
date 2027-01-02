# vitrine.jsonl mistura seis formatos e tem cinco linhas quebradas

São 1.417 linhas, lidas até o fim.

## O que está quebrado

Cinco linhas não são JSON válido, cada uma por um motivo.

A linha 1.257 está vazia e foi pulada.

## O que chama atenção

54 registros têm nivel erro, todos do formato evento, todos com servico cobranca, mensagem tentativa de conexão falhou e erro.codigo 501.

30 registros têm ok false, todos do formato leitura.

Os registros do formato leitura se concentram entre as linhas 466 e 620, onde são 135 das 155 linhas.

Os registros do formato mensagem se concentram entre as linhas 920 e 1.063, onde são 100 das 144 linhas.

O campo valor.token parece guardar um segredo, como senha ou chave de acesso. O valor não é mostrado aqui.

## Detalhes dos campos

O campo valor muda de tipo: objeto oito vezes, texto uma vez e lista uma vez.

O campo medidas.bateria é nulo em 37 das 385 vezes em que aparece.

O campo entrega é nulo em 61 das 345 vezes em que aparece.

Os campos medidas.temperatura, itens[].preco e total guardam números como texto.

## Os formatos

O campo tipo separa os registros em seis formatos: evento (440), leitura (385), pedido (345), mensagem (230), amostra (10) e guia (1).
