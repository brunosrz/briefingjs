# makefig — canivete suíço do repo (SCons).
#
# Uso: scons [alvo]
#
#   check      estrutura das peças + qualidade (pre-commit completo,
#              que inclui typecheck forte)
#   typecheck  tsc strict em todos os pacotes TS (src + testes)
#   test       testes unitários + ponta a ponta de tudo que existe
#              (plugin figma, builder, validador da prova)
#   prova      builda o lab/html e valida a prova .txt e o
#              .fig (seções da régua, componentes, theme, VAZIO);
#              falha de validação = exit != 0 (alias: validate)
#   lint       biome check + prettier --check
#   format     biome check --write + prettier --write
#   build      builda todas as peças (figma, builder, navegador,
#              vscode, server); peça ainda vazia reporta e pula
#   install    builda e instala o builder na máquina: binário
#              `makefig` em ~/.local/bin (PREFIX=... pra mudar),
#              rodável de qualquer lugar — `makefig build <pasta>`
#   uninstall  remove o que o install pôs
#   dist       empacota artefatos em dist/ (zip do plugin figma, zip
#              da extensão navegador, vsix do vscode, tarball builder)
#   deploy     server no Cloudflare via wrangler (quando existir)
#   clean      remove dist/ e artefatos de build
#
# Sem alvo: test. Qualquer comando que falhar derruba o alvo
# (exit != 0) — nada de "pula" silencioso pra coisa que existe.

import json
import os
import shutil
import subprocess

# Environment/Action/Default são globais injetados pelo SCons.
env = Environment(ENV=os.environ)  # noqa: F821

PECAS = [
    "packages/figma",
    "packages/builder",
    "packages/navegador",
    "packages/vscode",
    "server",
]
# Peças que podem ter package.json com scripts próprios.
PECAS_NODE = ["packages/builder", "packages/navegador", "packages/vscode", "server"]


def rodar(comando, cwd="."):
    """Roda e propaga a falha: retorno != 0 derruba o alvo."""
    print(f"$ {' '.join(comando)}" + (f"  (em {cwd})" if cwd != "." else ""))
    return subprocess.run(comando, check=False, cwd=cwd).returncode


def scripts_da_peca(peca):
    caminho = os.path.join(peca, "package.json")
    if not os.path.isfile(caminho):
        return {}
    with open(caminho, encoding="utf-8") as arquivo:
        return json.load(arquivo).get("scripts", {})


def alvo(nome, funcao):
    acao = Action(funcao, f"== {nome}")  # noqa: F821
    node = env.Command(nome, [], acao)
    env.AlwaysBuild(node)
    return node


def fazer_check(target, source, env):
    faltando = [
        p
        for p in PECAS + ["lab/html", "docs/SITE-DE-REFERENCIA.md"]
        if not os.path.exists(p)
    ]
    for peca in PECAS:
        print(f"{'FALTA' if peca in faltando else 'ok'}: {peca}")
    if faltando:
        print(f"estrutura incompleta: {', '.join(faltando)}")
        return 1
    return rodar(["pre-commit", "run", "--all-files"])


def tsconfigs():
    achados = []
    for base in ["packages", "server"]:
        for raiz, pastas, arquivos in os.walk(base):
            pastas[:] = [
                p for p in pastas if p not in ("node_modules", "dist", "dist-test")
            ]
            for arquivo in arquivos:
                if arquivo.startswith("tsconfig") and arquivo.endswith(".json"):
                    achados.append(os.path.join(raiz, arquivo))
    return sorted(achados)


def fazer_typecheck(target, source, env):
    configs = tsconfigs()
    if not configs:
        print("nenhum tsconfig encontrado — isso é erro, não pula")
        return 1
    tsc = os.path.join("node_modules", ".bin", "tsc")
    for config in configs:
        codigo = rodar([tsc, "--noEmit", "-p", config])
        if codigo:
            return codigo
    print(f"typecheck ok em {len(configs)} tsconfig(s)")
    return 0


def fazer_test(target, source, env):
    passos = [
        ["node", "--check", "packages/figma/code.js"],
        ["node", "packages/figma/test-mock.js"],
        ["node", "packages/figma/test-bundle.js"],
        ["node", "--test", "tools/validar-prova.test.mjs"],
    ]
    for comando in passos:
        codigo = rodar(comando)
        if codigo:
            return codigo
    for peca in PECAS_NODE:
        if "test" in scripts_da_peca(peca):
            codigo = rodar(["bun", "run", "test"], cwd=peca)
            if codigo:
                return codigo
        else:
            print(f"pula testes: {peca} (ainda vazio)")
    return 0


def fazer_build(target, source, env):
    print("build figma: plugin JS puro, nada a compilar")
    codigo = rodar(["node", "--check", "packages/figma/code.js"])
    if codigo:
        return codigo
    for peca in PECAS_NODE:
        if "build" in scripts_da_peca(peca):
            codigo = rodar(["bun", "run", "build"], cwd=peca)
            if codigo:
                return codigo
        else:
            print(f"pula build: {peca} (ainda vazio)")
    return 0


def prefixo():
    return os.environ.get("PREFIX") or os.path.expanduser("~/.local")


def fazer_install(target, source, env):
    codigo = fazer_build(target, source, env)
    if codigo:
        return codigo
    destino = os.path.join(prefixo(), "share", "makefig")
    binario = os.path.join(prefixo(), "bin", "makefig")
    if os.path.isdir(destino):
        shutil.rmtree(destino)
    shutil.copytree("packages/builder/dist", os.path.join(destino, "dist"))
    os.makedirs(os.path.dirname(binario), exist_ok=True)
    with open(binario, "w", encoding="utf-8") as arquivo:
        arquivo.write(
            f'#!/bin/sh\nexec node "{os.path.join(destino, "dist", "cli.js")}" "$@"\n'
        )
    os.chmod(binario, 0o755)
    print(f"instalado: {binario} (builder em {destino})")
    if os.path.dirname(binario) not in os.environ.get("PATH", "").split(":"):
        print(f"aviso: {os.path.dirname(binario)} não está no PATH")
    return rodar([binario, "--ajuda"])


def fazer_uninstall(target, source, env):
    destino = os.path.join(prefixo(), "share", "makefig")
    binario = os.path.join(prefixo(), "bin", "makefig")
    if os.path.isdir(destino):
        shutil.rmtree(destino)
    if os.path.exists(binario):
        os.remove(binario)
    print(f"removido: {binario} e {destino}")
    return 0


def fazer_prova(target, source, env):
    # A prova valida o builder compilado; builda antes pra não
    # validar binário velho.
    codigo = fazer_build(target, source, env)
    if codigo:
        return codigo
    return rodar(["node", "tools/validar-prova.mjs"])


def fazer_lint(target, source, env):
    codigo = rodar(["./node_modules/.bin/biome", "check", "."])
    if codigo:
        return codigo
    return rodar(
        ["./node_modules/.bin/prettier", "--check", "**/*.{md,html,css,yaml,yml}"]
    )


def fazer_format(target, source, env):
    codigo = rodar(["./node_modules/.bin/biome", "check", "--write", "."])
    if codigo:
        return codigo
    return rodar(
        ["./node_modules/.bin/prettier", "--write", "**/*.{md,html,css,yaml,yml}"]
    )


def fazer_dist(target, source, env):
    codigo = fazer_build(target, source, env)
    if codigo:
        return codigo
    os.makedirs("dist", exist_ok=True)
    passos = [
        (
            [
                "zip",
                "-qr",
                "../../dist/makefig-figma.zip",
                "manifest.json",
                "code.js",
                "ui.html",
            ],
            "packages/figma",
            "dist/makefig-figma.zip ok",
        )
    ]
    if os.path.isfile("packages/navegador/manifest.json"):
        passos.append(
            (
                ["zip", "-qr", "../../dist/makefig-navegador.zip", ".", "-x", "*.md"],
                "packages/navegador",
                "dist/makefig-navegador.zip ok",
            )
        )
    else:
        print("pula dist navegador (ainda vazio)")
    if os.path.isfile("packages/vscode/package.json"):
        passos.append(
            (
                [
                    "bun",
                    "x",
                    "@vscode/vsce",
                    "package",
                    "--out",
                    "../../dist/makefig-vscode.vsix",
                ],
                "packages/vscode",
                "dist/makefig-vscode.vsix ok",
            )
        )
    else:
        print("pula dist vscode (ainda vazio)")
    if os.path.isfile("packages/builder/package.json"):
        passos.append(
            (
                ["bun", "pm", "pack", "--destination", "../../dist"],
                "packages/builder",
                "dist tarball builder ok",
            )
        )
    else:
        print("pula dist builder (ainda vazio)")
    for comando, cwd, mensagem in passos:
        codigo = rodar(comando, cwd=cwd)
        if codigo:
            return codigo
        print(mensagem)
    return 0


def fazer_deploy(target, source, env):
    if os.path.isfile("server/wrangler.toml") or os.path.isfile(
        "server/wrangler.jsonc"
    ):
        return rodar(["bun", "x", "wrangler", "deploy"], cwd="server")
    print("pula deploy: server ainda nao existe")
    return 0


def fazer_clean(target, source, env):
    for caminho in ["dist", ".sconsign.dblite"]:
        if os.path.isdir(caminho):
            shutil.rmtree(caminho)
        elif os.path.exists(caminho):
            os.remove(caminho)
    for base in ["packages", "server"]:
        for raiz, pastas, _ in os.walk(base):
            # Nunca entrar em node_modules nem em fixtures: dist/ lá
            # dentro é de dependência, não nosso (apagar quebra o
            # dev server da fixture vite-react).
            pastas[:] = [p for p in pastas if p not in ("node_modules", "fixtures")]
            for nome in ("dist", "dist-test"):
                if nome in pastas:
                    shutil.rmtree(os.path.join(raiz, nome))
                    pastas.remove(nome)
    print("limpo")
    return 0


check = alvo("check", fazer_check)
typecheck = alvo("typecheck", fazer_typecheck)
test = alvo("test", fazer_test)
prova = alvo("prova", fazer_prova)
validate = alvo("validate", fazer_prova)
lint = alvo("lint", fazer_lint)
formatar = alvo("format", fazer_format)
build = alvo("build", fazer_build)
install = alvo("install", fazer_install)
uninstall = alvo("uninstall", fazer_uninstall)
dist = alvo("dist", fazer_dist)
deploy = alvo("deploy", fazer_deploy)
clean = alvo("clean", fazer_clean)

Default(test)  # noqa: F821
