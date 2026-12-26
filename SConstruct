# makefig — canivete suíço do repo (SCons).
#
# Uso: scons [alvo]
#
#   check    estrutura das peças + qualidade (pre-commit completo)
#   test     testes de tudo que existe
#   lint     biome check + prettier --check
#   format   biome format/check --write + prettier --write
#   build    builda todas as peças (figma, builder, navegador,
#            vscode, server); peça ainda vazia reporta e pula
#   dist     empacota artefatos em dist/ (zip do plugin figma, zip
#            da extensão navegador, vsix do vscode, tarball builder)
#   deploy   server no Cloudflare via wrangler (quando existir)
#   clean    remove dist/ e artefatos de build
#
# Sem alvo: test.

import os
import shutil

env = Environment(ENV=os.environ)

PECAS = ["packages/figma", "packages/builder", "packages/navegador",
         "packages/vscode", "server"]


def alvo(nome, comando):
    node = env.Command(nome, [], comando)
    env.AlwaysBuild(node)
    return node


check = alvo(
    "check",
    "for p in " + " ".join(PECAS) + "; do "
    "test -d $$p && echo \"ok: $$p\" || echo \"FALTA: $$p\"; done"
    " && pre-commit run --all-files",
)

test = alvo(
    "test",
    "node --check packages/figma/code.js"
    " && node packages/figma/test-mock.js && node packages/figma/test-bundle.js"
    " && for p in packages/builder packages/navegador packages/vscode server; do "
    "if [ -f $$p/package.json ] && grep -q '\"test\"' $$p/package.json; "
    "then (cd $$p && bun run test); else echo \"pula testes: $$p (ainda vazio)\"; fi; done",
)

lint = alvo(
    "lint",
    "./node_modules/.bin/biome check ."
    " && ./node_modules/.bin/prettier --check '**/*.{md,html,css,yaml,yml}'",
)

formatar = alvo(
    "format",
    "./node_modules/.bin/biome check --write ."
    " && ./node_modules/.bin/prettier --write '**/*.{md,html,css,yaml,yml}'",
)

build = alvo(
    "build",
    "echo 'build figma: plugin JS puro, nada a compilar'"
    " && node --check packages/figma/code.js"
    " && for p in packages/builder packages/navegador packages/vscode server; do "
    "if [ -f $$p/package.json ] && grep -q '\"build\"' $$p/package.json; "
    "then (cd $$p && bun run build); else echo \"pula build: $$p (ainda vazio)\"; fi; done",
)

dist = alvo(
    "dist",
    "mkdir -p dist"
    " && (cd packages/figma && zip -qr ../../dist/makefig-figma.zip"
    " manifest.json code.js ui.html)"
    " && echo 'dist/makefig-figma.zip ok'"
    " && if [ -f packages/navegador/manifest.json ]; then"
    " (cd packages/navegador && zip -qr ../../dist/makefig-navegador.zip . -x '*.md');"
    " echo 'dist/makefig-navegador.zip ok';"
    " else echo 'pula dist navegador (ainda vazio)'; fi"
    " && if [ -f packages/vscode/package.json ]; then"
    " (cd packages/vscode && bun x @vscode/vsce package"
    " --out ../../dist/makefig-vscode.vsix);"
    " echo 'dist/makefig-vscode.vsix ok';"
    " else echo 'pula dist vscode (ainda vazio)'; fi"
    " && if [ -f packages/builder/package.json ]; then"
    " (cd packages/builder && bun pm pack --destination ../../dist);"
    " echo 'dist tarball builder ok';"
    " else echo 'pula dist builder (ainda vazio)'; fi",
)

deploy = alvo(
    "deploy",
    "if [ -f server/wrangler.toml ] || [ -f server/wrangler.jsonc ]; then"
    " (cd server && bun x wrangler deploy);"
    " else echo 'pula deploy: server ainda nao existe'; fi",
)

clean = alvo(
    "clean",
    "rm -rf dist .sconsign.dblite"
    " && find packages server -name dist -type d -prune -exec rm -rf {} +"
    " && echo limpo",
)

env.Depends(dist, build)
Default(test)
