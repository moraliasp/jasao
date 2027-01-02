---
name: Jasão
description: O arquivo contado em prosa, com a prova ao lado e o lugar marcado na coluna.
colors:
  tinta: "#16283f"
  tinta-2: "#566476"
  tinta-3: "#647182"
  papel: "#ffffff"
  painel: "#eef2f5"
  linha: "#d9e0e7"
  linha-forte: "#c3ccd6"
  link: "#0059bd"
  foco: "#007aff"
  quebra: "#b3261e"
  ok: "#1a7f37"
  mudanca: "#9a6700"
  solo-ocre: "#d9a021"
  solo-petroleo: "#2f7f86"
  solo-ferrugem: "#c2553a"
  solo-violeta: "#7b5aa6"
  solo-outros: "#7d8998"
  noite-papel: "#15191f"
  noite-painel: "#1c222a"
  noite-tinta: "#eef1f5"
  noite-tinta-2: "#9aa6b5"
  noite-link: "#85c2ff"
  noite-quebra: "#ff9a8a"
  noite-botao: "#d9a021"
typography:
  manchete:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 700
    lineHeight: 1.18
    letterSpacing: "-0.02em"
  titulo:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.35
  relato:
    fontFamily: "ui-serif, New York, Charter, Georgia, Noto Serif, serif"
    fontSize: "18px"
    lineHeight: 1.58
  interface:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, sans-serif"
    fontSize: "13px"
    lineHeight: 1.45
  dado:
    fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
    lineHeight: 1.65
rounded:
  trecho: "3px"
  foco: "4px"
  controle: "6px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  texto: "48px"
components:
  botao:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.controle}"
    padding: "0 10px"
    height: "24px"
  botao-forte:
    backgroundColor: "{colors.tinta}"
    textColor: "{colors.papel}"
    rounded: "{rounded.controle}"
    padding: "0 13px"
    height: "30px"
  botao-forte-noite:
    backgroundColor: "{colors.noite-botao}"
    textColor: "{colors.noite-papel}"
    rounded: "{rounded.controle}"
    padding: "0 13px"
    height: "30px"
---

# Jasão

## Overview

**Testemunho + relatório.** O app lê o arquivo inteiro e conta o que achou em frases. Cada frase abre a prova ao lado, e a coluna de solo, à esquerda, mostra onde aquilo está. O nome vem do testemunho de sondagem: o cilindro de solo que mostra as camadas de um terreno.

Ordem de leitura, igual em Relatório, capítulo de formato e Comparar: manchete, texto, prova, lugar na coluna. Quem quer os dados crus vai a Registros (Tabela, Árvore, Texto).

Ferramenta nativa primeiro: controles, atalhos e fontes do sistema. A personalidade fica na coluna e no texto, não nos controles.

Os valores valem para o Mac. Os tokens vivem no `:root` de `app/index.html`; Windows e Linux trocam fonte, destaque e raio por `data-os`. Se este documento e o CSS divergirem, vale o CSS.

## Colors

- **Tinta e papel** fazem quase toda a tela. O painel cinza-azulado é só da coluna, das abas de arquivo e dos blocos de código.
- **Cores de solo** (ocre, petróleo, ferrugem, violeta) identificam formatos, na ordem de frequência, e nada mais. Cada uma tem também uma textura própria: cor nunca é a única pista.
- **Quebra** marca JSON inválido e mudança incompatível. Não serve de destaque.
- **Link** é texto clicável. O azul de foco (`--accent`) não passa como texto; use `--accent-fg`.
- **Antes e agora** usam vermelho e verde em 24% sobre o fundo, sempre com o rótulo escrito.
- No escuro o botão forte vira ocre, porque a tinta escura sumiria.

## Typography

- **Serifa** só no relato. É o que separa "o app está contando" de "isto é controle".
- **Sem serifa** em manchetes, títulos e interface.
- **Mono** em tudo que veio do arquivo: campos, valores, linhas, schema. Nome de campo dentro da frase também.
- Números tabulares em contagens e colunas. Linha de texto com no máximo 34em.
- Só fontes do sistema.

## Layout

- Coluna de solo fixa à esquerda, 252px; 92px até 860px de largura, só com as camadas.
- Três áreas na barra: Relatório, Registros e Comparar. Em Registros, as vistas ficam em abas logo abaixo.
- Relatório e Comparar: texto à esquerda, prova à direita. Até 960px, a prova vai para baixo.
- Margem de 48px no texto e na barra de Comparar; 24px em janela estreita e nos painéis.
- O registro do filtro jq fica à direita da lista; até 860px, embaixo dela.
- Janela mínima: 480 × 320.

## Elevation & Depth

Plano. Linhas de 1px separam as áreas. Sombra só no que flutua (menu, diálogo) e no fio de contorno dos botões.

## Shapes

Raio de 6px em controles, 4px no foco e 3px em trechos marcados. A coluna é a única forma orgânica: camadas onduladas, com fenda clara em cada linha quebrada.

## Components

- **Trecho com prova:** sublinhado no texto. Escolhido, vira tinta cheia com letra clara. Só o começo da frase é clicável.
- **Prova:** título, contagem do arquivo inteiro, até 50 itens, botão que diz aonde leva ("Abrir linha 52 nos registros").
- **Coluna de solo:** camadas por formato, linhas quebradas na margem direita, resultados do filtro na esquerda. Apaga as camadas e acende só o trecho da prova aberta.
- **Campo de busca:** um campo para texto e jq. O botão à esquerda mostra o modo; com resultado aberto, o campo procura dentro dele.
- **Cabeçalho de resultado:** contagem, onde aparecem, o filtro, os erros e a volta ao arquivo.
- **Par antes e agora:** o mesmo registro nas duas versões, com o valor trocado marcado.
- **Botões:** um forte por painel; os demais, discretos.
- **Estados:** todo controle tem foco visível. Vazio, carregando e erro dizem o que houve em uma frase.
- **Movimento:** de 0,15 s a 0,3 s, só para mudança de estado, e desligado com "reduzir movimento".

## Do's and Don'ts

- Faça a frase citar o número exato e a prova mostrar os registros.
- Faça o botão dizer o destino e a quantidade.
- Mantenha 4,5:1 em todo texto, nos dois temas, inclusive no travessão de célula vazia.
- Não mostre valor de segredo, nem na prova.
- Não use cor de solo como enfeite nem em controle.
- Não crie cartão, ícone decorativo ou gráfico ao lado da coluna: ela já é o gráfico.
- Não ponha serifa em controle nem mono em texto corrido.
