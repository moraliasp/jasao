# vitrine.jsonl mixes six formats and has five broken lines

It has 1,417 lines, read to the end.

## What's broken

Five lines are not valid JSON, each for a different reason.

Line 1,257 is empty and was skipped.

## What stands out

54 records have nivel erro, all in the evento format, all with servico cobranca, mensagem tentativa de conexão falhou and erro.codigo 501.

30 records have ok false, all in the leitura format.

Records in the leitura format cluster between lines 466 and 620, making up 135 of the 155 lines.

Records in the mensagem format cluster between lines 920 and 1,063, making up 100 of the 144 lines.

The field valor.token seems to hold a secret, such as a password or access key. Its value is not shown here.

## Field details

The field valor changes type: object eight times, string once and array once.

The field medidas.bateria is null in 37 of the 385 times it appears.

The field entrega is null in 61 of the 345 times it appears.

The fields medidas.temperatura, itens[].preco and total store numbers as text.

## The formats

The field tipo splits the records into six formats: evento (440), leitura (385), pedido (345), mensagem (230), amostra (10) and guia (1).
