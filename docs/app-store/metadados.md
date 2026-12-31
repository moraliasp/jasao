# Metadados da App Store

Rascunho para o App Store Connect. Revisar antes de enviar. Limites da Apple entre parênteses.

| Campo | pt-BR | en-US |
|---|---|---|
| Nome (30) | Jasão | Jasão |
| Subtítulo (30) | Visualizador de JSON e JSONL | JSON & JSONL viewer |
| Categoria | Ferramentas de desenvolvedor (secundária: Produtividade) | Developer Tools (secondary: Productivity) |
| Preço | Gratuito | Free |
| Classificação etária | 4+ (sem conteúdo gerado por usuário nem web aberta) | 4+ |
| URL de suporte | https://github.com/moraliasp/jasao/issues | idem |
| URL de marketing | https://github.com/moraliasp/jasao | idem |
| URL da política de privacidade | https://github.com/moraliasp/jasao/blob/main/docs/app-store/privacidade.md | idem |
| Copyright | © 2026 Moralia | © 2026 Moralia |

## Texto promocional (170)

- **pt-BR:** Abra JSON e JSONL de gigabytes sem travar e entenda o arquivo: estrutura real, diff que diz o que quebra e schema Zod/JSON Schema já validado.
- **en-US:** Open multi-gigabyte JSON and JSONL without freezing, and understand the file: real structure, a diff that tells what breaks, and a validated Zod/JSON Schema.

## Palavras-chave (100, separadas por vírgula, sem espaço)

- **pt-BR:** `json,jsonl,ndjson,visualizador,jq,schema,zod,diff,log,api,yaml,msgpack,desenvolvedor,formatar`
- **en-US:** `json,jsonl,ndjson,viewer,jq,schema,zod,diff,logs,api,yaml,msgpack,developer,formatter,inspector`

## Descrição (4000)

### pt-BR

O Jasão abre arquivos JSON e JSONL de qualquer tamanho, de kilobytes a gigabytes, sem travar. É gratuito, somente leitura e nada sai da sua máquina.

ABRIR
• Arquivos enormes abrem na hora: o arquivo fica mapeado e a tela lê só o que está visível.
• .gz e .zst descompactados em streaming; também MessagePack, CBOR, BSON, YAML e TOML.
• Abas, arrastar e soltar, recentes e "Abrir URL…" (ou um cURL colado), sem cookies nem telemetria.
• Linha inválida não derruba o resto: aparece com posição e motivo.
• Modo vivo, como tail -f.

VER
• Árvore virtualizada, texto cru com realce e tabela com milhões de linhas, ordenável e filtrável.
• Valores inteligentes: datas, cores, imagens em base64, JWT decodificado e JSON dentro de texto.
• Máscara de segredos ligada por padrão.

ACHAR
• Busca por texto ou regex no arquivo inteiro.
• Consulta jq ao vivo, com exportação em JSONL ou CSV.
• Copiar caminho em jq, JSONPath, JSON Pointer e JavaScript.

ENTENDER
• A estrutura que os registros realmente têm: tipo, formato e presença de cada campo, com evidência.
• Diff estrutural entre duas versões, separando o que quebra quem consome do que é compatível.
• Exporte Zod 4, JSON Schema 2020-12 e TypeScript, conferidos registro a registro.
• Valide outro arquivo contra a estrutura salva ou um schema de fora.

O arquivo aberto nunca é alterado. "Salvar como" grava sempre um arquivo novo, mascarado por padrão.

Código aberto (MIT): github.com/moraliasp/jasao

### en-US

Jasão opens JSON and JSONL files of any size, from kilobytes to gigabytes, without freezing. It is free, read-only, and nothing leaves your Mac.

OPEN
• Huge files open instantly: the file is memory-mapped and the screen reads only what is visible.
• Streams .gz and .zst; also opens MessagePack, CBOR, BSON, YAML and TOML.
• Tabs, drag and drop, recent files and "Open URL…" (or a pasted cURL), with no cookies or telemetry.
• An invalid line does not break the rest: it is listed with position and reason.
• Live mode, like tail -f.

VIEW
• Virtualized tree, highlighted raw text, and a table that sorts and filters millions of rows.
• Smart values: dates, colors, base64 images, decoded JWTs and JSON inside strings.
• Secret masking on by default.

FIND
• Text or regex search across the whole file.
• Live jq queries, exportable as JSONL or CSV.
• Copy paths as jq, JSONPath, JSON Pointer and JavaScript.

UNDERSTAND
• The structure your records really have: type, format and presence of every field, with evidence.
• Structural diff between two versions, separating breaking from compatible changes.
• Export Zod 4, JSON Schema 2020-12 and TypeScript, checked against every record.
• Validate another file against the saved structure or an external schema.

The open file is never modified. "Save as" always writes a new file, masked by default.

Open source (MIT): github.com/moraliasp/jasao

## Notas para a revisão da Apple (App Review Information)

> Jasão is a read-only JSON/JSONL viewer. No account or login. To test: File › Open… any .json/.jsonl file, or launch with no file to see the bundled examples. Network is used only when the user chooses File › Open URL…. The app has no in-app purchases, ads or analytics.

## Capturas de tela

Mac: 1 a 10 imagens em 1280×800, 1440×900, 2560×1600 ou 2880×1800 (16:10). Sugestão: árvore,
tabela, estrutura, diff e exportar schema, com os exemplos embutidos (sem dado real de ninguém).
