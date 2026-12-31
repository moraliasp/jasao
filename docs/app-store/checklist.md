# Submissão à Mac App Store: checklist

O que o repo já tem e o que só o titular da conta Apple (equipe `Z5N3LZ72M6`, Moralia) pode fazer.

## No repo

| Item | Onde |
|---|---|
| Sandbox e permissões (arquivos escolhidos, marcas dos recentes, rede para "Abrir URL") | `app/src-tauri/loja/Entitlements.plist` |
| Recentes reabrem depois de reiniciar, dentro do sandbox | `app/src-tauri/src/recentes.rs` (marcas de segurança) |
| Manifesto de privacidade (sem coleta; motivos das APIs de data de arquivo, espaço livre e relógio) | `app/src-tauri/loja/PrivacyInfo.xcprivacy` |
| `ITSAppUsesNonExemptEncryption = false` | `app/src-tauri/loja/Info.plist` |
| Config da loja (sobrepõe a normal) | `app/src-tauri/tauri.appstore.conf.json` |
| Build universal, assinatura e `.pkg` | `scripts/app-store.sh` |
| Teste local no sandbox, sem certificados da loja | `scripts/app-store.sh --testar` |
| Ficha da loja (PT/EN) e política de privacidade | `docs/app-store/metadados.md`, `docs/app-store/privacidade.md` |

O build normal (Developer ID, fora da loja) não muda: a config da loja só entra no `app-store.sh`.

## Decisões pendentes

1. **Criptografia na exportação.** O app usa TLS padrão (rustls/ring) só para baixar a URL que o
   usuário pede. Isso costuma se enquadrar na isenção de HTTPS, e por isso o `Info.plist` declara
   `ITSAppUsesNonExemptEncryption = false`. Confirmar com o jurídico antes do envio.
2. **Versão.** O app está em `0.0.1`. A App Store aceita, mas o lançamento costuma sair como
   `1.0.0` (`version` em `Cargo.toml`, `tauri.conf.json` e `app/package.json`). Cada envio
   precisa de um número de build maior que o anterior.
3. **Nome.** Conferir no App Store Connect se "Jasão" está livre. Se não estiver, usar outro nome
   na loja (ex.: "Jasão: JSON Viewer") e manter o do app.
4. **Intel.** O script gera binário universal (arm64 + x86_64), o que dobra o tamanho do binário.
   Para só Apple Silicon, troque `universal-apple-darwin` por `aarch64-apple-darwin` no script;
   Macs Intel deixam de instalar.

## Passos manuais (conta Apple)

1. developer.apple.com › Certificates, Identifiers & Profiles:
   - **Identifier** (App ID, macOS): `br.com.moralia.jasao`, sem capabilities extras.
   - **Certificados:** "Apple Distribution" e "Mac Installer Distribution". Instale os dois no
     Keychain deste Mac. Hoje só há "Developer ID Application" e "Apple Development".
   - **Perfil:** "Mac App Store Connect" para o App ID acima, com o certificado Apple Distribution.
     Salve como `app/src-tauri/loja/embedded.provisionprofile` (está no `.gitignore`).
2. App Store Connect › Apps › "+": plataforma macOS, bundle ID `br.com.moralia.jasao`, SKU `jasao`.
3. Publique `privacidade.md` (ex.: GitHub Pages do repo) e preencha a ficha com `metadados.md`.
   Em "App Privacy", responda "Data Not Collected".
4. Gere o pacote:
   ```bash
   APP_ID="Apple Distribution: MORALIA SERVICOS ESPECIALIZADOS LTDA (Z5N3LZ72M6)" \
   PKG_ID="3rd Party Mac Developer Installer: MORALIA SERVICOS ESPECIALIZADOS LTDA (Z5N3LZ72M6)" \
   scripts/app-store.sh
   ```
5. Envie `target/app-store/Jasão.pkg` pelo app Transporter (ou `xcrun altool --upload-app`).
   Depois de processado, ele aparece em TestFlight; teste no Mac antes de mandar para revisão.
6. Capturas de tela (16:10, ver `metadados.md`), classificação 4+, preço gratuito, enviar para
   revisão.

## Comportamento no sandbox

Conferido em 31/12/2026 com `scripts/app-store.sh --testar` (assinatura ad hoc, só as permissões
do sandbox):

| O quê | Resultado |
|---|---|
| Abre arquivo pelo Finder (`open -a`) | ok: o contêiner `~/Library/Containers/br.com.moralia.jasao` foi criado, e `recentes.json` e `marcas.json` foram gravados lá |
| Marca de segurança do recente | ok: criada dentro do sandbox (784 bytes) |
| Bloqueios no log do sistema | só uma consulta do WebKit ao `com.apple.Safari.SafeBrowsing.Service`, inofensiva |
| Filho do jq / "Salvar como" (o próprio app relançado) | ok em app de prova com as mesmas permissões: o filho roda, lê o arquivo que o pai recebeu do usuário e não grava fora do concedido |

Não conferido (precisa de clique na interface; testar no TestFlight antes de mandar à revisão):

- **Abrir recente depois de reiniciar o app.** A marca resolve no teste de unidade, mas fora do
  sandbox.
- **"Salvar como" gravando no destino escolhido.** A herança do filho foi provada para leitura; a
  gravação depende do mesmo mecanismo.
- **"Abrir URL…"** com a permissão de rede.
- **Abrir pasta** (linha do tempo) e **diff** com o segundo arquivo escolhido no diálogo.

O que muda em relação ao app de fora da loja:

- **Segunda instância:** o plugin de instância única usa um socket em `/tmp`, que o sandbox
  bloqueia. O app segue abrindo normalmente; quem garante uma instância só é o próprio macOS
  (abrir um arquivo com o app aberto entrega o arquivo à janela existente).
- **Arquivo passado na linha de comando** (`Jasão.app/Contents/MacOS/app arquivo.json`): o
  sandbox nega, porque só o Finder, o diálogo e o arrastar concedem acesso. Na loja não há CLI.
- **CLI `jasao`:** não vai na loja (o pacote leva só o app).
