#!/usr/bin/env bash
# Pacote da Mac App Store: app universal (arm64 + x86_64) com sandbox, assinado, num .pkg.
#   scripts/app-store.sh                 compila, assina e gera target/app-store/Jasão.pkg
#   scripts/app-store.sh --testar        sem certificados da loja: assina ad hoc só com o sandbox
#                                        e abre o app, para conferir o comportamento no sandbox
# Requisitos e passos manuais (certificados, perfil, App Store Connect): docs/app-store/checklist.md.
#   APP_ID   identidade "Apple Distribution: …" (ou "3rd Party Mac Developer Application: …")
#   PKG_ID   identidade "3rd Party Mac Developer Installer: …"
#   app/src-tauri/loja/embedded.provisionprofile   perfil "Mac App Store" do br.com.moralia.jasao
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

alvo="${CARGO_TARGET_DIR:-target}"
saida=target/app-store
app=$alvo/universal-apple-darwin/release/bundle/macos/Jasão.app
loja=app/src-tauri/loja
rustup target add aarch64-apple-darwin x86_64-apple-darwin >/dev/null
(cd app && pnpm install --frozen-lockfile >/dev/null)

if [ "${1:-}" = "--testar" ]; then
  # O build do teste não leva o perfil (não existe ainda) nem o id da equipe nas entitlements:
  # sem perfil, o macOS recusa abrir app com application-identifier.
  (cd app && pnpm tauri build --target aarch64-apple-darwin --bundles app --config \
    '{"bundle":{"macOS":{"infoPlist":"loja/Info.plist","files":{"Resources/PrivacyInfo.xcprivacy":"loja/PrivacyInfo.xcprivacy"}}}}')
  app=$alvo/aarch64-apple-darwin/release/bundle/macos/Jasão.app
  ent=$(mktemp -t jasao-ent)
  cp "$loja/Entitlements.plist" "$ent"
  # PlistBuddy e não plutil: o plutil lê os pontos da chave como caminho aninhado.
  /usr/libexec/PlistBuddy -c "Delete :com.apple.application-identifier" \
    -c "Delete :com.apple.developer.team-identifier" "$ent"
  codesign --force --deep --sign - --entitlements "$ent" "$app"
  codesign -d --entitlements - "$app" 2>/dev/null | grep -q app-sandbox
  echo "sandbox ligado em $app; abrindo…" >&2
  open "$app"
  exit 0
fi

: "${APP_ID:?defina APP_ID (Apple Distribution: …)}"
: "${PKG_ID:?defina PKG_ID (3rd Party Mac Developer Installer: …)}"
[ -s "$loja/embedded.provisionprofile" ] || {
  echo "falta $loja/embedded.provisionprofile (ver docs/app-store/checklist.md)" >&2
  exit 1
}

# O tauri assina o app e o binário com APPLE_SIGNING_IDENTITY e as entitlements da config.
(cd app && APPLE_SIGNING_IDENTITY="$APP_ID" pnpm tauri build --target universal-apple-darwin \
  --bundles app --config src-tauri/tauri.appstore.conf.json)
codesign --verify --strict --deep "$app"
codesign -d --entitlements - "$app" 2>/dev/null | grep -q app-sandbox

mkdir -p "$saida"
# shortcut: o productbuild (InstallCmds-883) grava payload vazio quando o caminho do componente
# tem "ã" composto (NFC), que é como o tauri nomeia o bundle. Com o nome decomposto (NFD) sai inteiro.
palco=$(mktemp -d)
trap 'rm -rf "$palco"' EXIT
ditto "$app" "$palco/$(printf 'Jasa\xcc\x83o.app')"
xcrun productbuild --sign "$PKG_ID" --component "$palco"/*.app /Applications "$saida/Jasão.pkg"
# Confere que o pacote leva o app (o vazio tem ~14 KB).
[ "$(stat -f %z "$saida/Jasão.pkg")" -gt 1000000 ] || { echo "pacote sem o app" >&2; exit 1; }
echo "pronto: $saida/Jasão.pkg (envie pelo Transporter ou: xcrun altool --upload-app -t macos -f …)" >&2
