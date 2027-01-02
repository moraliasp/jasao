# leitura: 385 registros, todos com os mesmos campos

São 385 dos 1.411 registros do arquivo. Eles se concentram entre as linhas 466 e 620, onde são 135 das 155 linhas.

## Três cuidados antes de usar

30 registros têm ok false.

O campo medidas.temperatura guarda número como texto, de 18.0 a 29.9. Quem soma ou compara precisa converter antes.

O campo medidas.bateria é nulo em 37 registros. Nos outros, vai de 0.01 a 1.0.

## O restante está regular

O campo sensor é estufa-sul em 90 registros, telhado em 80, câmara-fria em 75, porão em 75 e estufa-norte em 65.

O campo medidas.umidade é sempre um inteiro, de 40 a 89.

O campo momento é sempre texto.
