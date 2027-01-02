# pedido: 345 registros

São 345 dos 1.411 registros do arquivo.

## Três cuidados antes de usar

O campo itens[].preco guarda número como texto. Quem soma ou compara precisa converter antes.

O campo total guarda número como texto, de 12.90 a 749.37. Quem soma ou compara precisa converter antes.

O campo entrega é nulo em 61 registros.

## O restante está regular

O campo pago é true em 270 registros e false em 75.

O campo entrega.prazo_dias é sempre um inteiro, de 2 a 10.

Os campos codigo, momento, cliente e entrega.rastreio são sempre texto.
