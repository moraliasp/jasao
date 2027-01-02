# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Interface web dentro de Tauri 2: Vite + TypeScript sem framework. Roda no macOS; Windows tem build não testado em uso.)

## Users

Principal (confirmado, 31/12/2026): dev que investiga dados. Recebe um dump ou log JSONL grande e precisa entender a estrutura, achar o problema e gerar o schema.

## Product Purpose

Abrir, ler e explicar arquivos JSON e JSONL de qualquer tamanho, somente leitura, de graça, em português e inglês. Dá certo quando o dev entende um arquivo desconhecido e sai com a resposta ou o schema.

## Positioning

Explica o arquivo: a estrutura que os registros realmente têm, o que mudou entre duas versões e se quebra quem consome, e o schema pronto (Zod, JSON Schema, TypeScript) conferido contra cada registro.

## Capabilities and Constraints

- Três áreas: Relatório (Resumo, Estrutura, Exportar), Registros (Tabela, Árvore, Texto) e Comparar (Diff); além de busca, consulta jq, régua do arquivo inteiro, laudo/inspetor, abas e recentes.
- O arquivo nunca vai inteiro para a tela: listas virtualizadas, o Rust entrega janelas.
- Varredura completa, nunca amostra escondida. Fiel ao byte. Tudo cancelável. O arquivo aberto nunca é alterado.
- Segredos mascarados por padrão.
- O redesign pode mudar aparência, layout, navegação e funções (confirmado).

## Brand Commitments

- Nome Jasão e ícone atual do app.
- Parecer app nativo do Mac.
- Tema claro e escuro com a mesma qualidade.

## Known Problems

Confirmados: o visual é genérico (nada é reconhecível como Jasão) e a tela é confusa ou carregada.

## Evidence on Hand

- Dados fictícios: `app/src-tauri/exemplos/vitrine.jsonl`.
- Medidas: `README.md` ("Em números") e `docs/decisoes.md`.

## Accessibility & Inclusion

Árvore com papéis ARIA, navegação completa por teclado e contraste de texto 4,5:1.
