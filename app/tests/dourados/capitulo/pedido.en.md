# pedido: 345 records

They are 345 of the 1,411 records in the file.

## Three cautions before using it

The field itens[].preco stores a number as text. Convert it before adding or comparing.

The field total stores a number as text, from 12.90 to 749.37. Convert it before adding or comparing.

The field entrega is null in 61 records.

## The rest is regular

The field pago is true in 270 records and false in 75.

The field entrega.prazo_dias is always an integer, from 2 to 10.

The fields codigo, momento, cliente and entrega.rastreio are always strings.
