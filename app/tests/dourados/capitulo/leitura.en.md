# leitura: 385 records, all with the same fields

They are 385 of the 1,411 records in the file. They cluster between lines 466 and 620, making up 135 of the 155 lines.

## Three cautions before using it

30 records have ok false.

The field medidas.temperatura stores a number as text, from 18.0 to 29.9. Convert it before adding or comparing.

The field medidas.bateria is null in 37 records. In the others, it goes from 0.01 to 1.0.

## The rest is regular

The field sensor is estufa-sul in 90 records, telhado in 80, câmara-fria in 75, porão in 75 and estufa-norte in 65.

The field medidas.umidade is always an integer, from 40 to 89.

The field momento is always a string.
