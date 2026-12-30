# briefingjs — canivete suíço do repo (SCons).
#
# Uso: scons [alvo]
#
#   help       esta ajuda (também é o que roda sem alvo)
#   check      estrutura das peças + qualidade (pre-commit completo,
#              que inclui typecheck forte)
#   typecheck  tsc strict em todos os pacotes TS
#   test       testes TDD do modelo novo, descobertos em tests/ e
#              tools/*.test.mjs; sem teste ainda, reporta e passa
#              (a suíte do modelo antigo foi removida na refatoração
#              componentes-primeiro, 2026-12-28)
#   build-check builda os labs com Playwright (captura renderizada,
#              retângulos reais) e verifica o .txt e o .fig
#              de cada um (seções, componentes, theme, VAZIO,
#              geometria); com html e tanstack juntos, roda também
#              a equivalência cruzada html×tanstack (conteúdo
#              visível/semântico por tela/estado, oculto declared
#              à parte — tools/lab-equivalence.mjs);
#              sem navegador, falha — nada de fetch;
#              sem rota roda em todos, com rota só naquele:
#              scons build-check --tanstack ou scons build-check -- tanstack
#              (aliases temporários: prova, validate)
#   lint       biome check + prettier --check
#   format     biome check --write + prettier --write
#   build      builda todas as peças (figma, builder, navegador,
#              vscode, server); peça ainda vazia reporta e pula
#   install    builda e instala o pacote único na máquina: binário
#              `briefingjs` em ~/.local/bin (PREFIX=... pra mudar),
#              rodável de qualquer lugar — `briefingjs build <pasta>`
#   uninstall  remove o que o install pôs
#   dist       empacota artifacts em dist/ (zip do plugin figma, zip
#              da extensão navegador, vsix do vscode, tarball do pacote)
#   deploy     server no Cloudflare via wrangler (quando existir)
#   clean      remove dist/ e artifacts de build
#   dev        serve um lab: scons dev --html, scons dev --tanstack
#              ou scons dev -- html|tanstack|...
#              (html via uv, outros pelo dev server da stack)
#
# Sem alvo: help. Qualquer comando que falhar derruba o alvo
# (exit != 0) — nada de "pula" silencioso pra coisa que existe.
#
# Clone limpo funciona direto: todo alvo que precisa de
# dependência (tsc, biome, prettier, @types/node...) roda
# `bun install` sozinho antes, se o node_modules faltar ou
# estiver desatualizado em relação ao bun.lock/manifests.

import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

# Environment/Action/Default/BUILD_TARGETS são globais do SCons.
env = Environment(ENV=os.environ)  # noqa: F821

# `scons dev -- <lab>`: o que vem depois do -- é argumento do alvo
# dev, não alvo do SCons — tira de BUILD_TARGETS pra ele não
# tentar buildar um alvo chamado "html".
ARGS_DEV = []
if "--" in sys.argv:
    ARGS_DEV = sys.argv[sys.argv.index("--") + 1 :]
    for argumento in ARGS_DEV:
        if argumento in BUILD_TARGETS:  # noqa: F821
            BUILD_TARGETS.remove(argumento)  # noqa: F821

# Forma grudada também: `scons dev --tanstack`, `scons build-check --html`.
# Sem registrar, o SCons morre com "no such option: --tanstack" antes
# de ler o alvo — então cada lab vira uma opção booleana própria.
LABS = (
    sorted(
        nome for nome in os.listdir("labs") if os.path.isdir(os.path.join("labs", nome))
    )
    if os.path.isdir("labs")
    else []
)
for _lab in LABS:
    AddOption(  # noqa: F821
        f"--{_lab}",
        dest=f"lab_{_lab.replace('-', '_')}",
        action="store_true",
        default=False,
        help=f"lab {_lab} (scons dev --{_lab} / scons build-check --{_lab})",
    )
LABS_GRUDADOS = [
    lab
    for lab in LABS
    if GetOption(f"lab_{lab.replace('-', '_')}")  # noqa: F821
]
if len(LABS_GRUDADOS) > 1:
    print(f"um lab por vez — veio grudado: {', '.join(LABS_GRUDADOS)}")
    sys.exit(2)
if LABS_GRUDADOS:
    if ARGS_DEV and ARGS_DEV[0].removeprefix("labs/").rstrip("/") != LABS_GRUDADOS[0]:
        print(
            f"lab grudado ({LABS_GRUDADOS[0]}) e lab depois do -- "
            f"({ARGS_DEV[0]}) não batem — passe um só"
        )
        sys.exit(2)
    if not ARGS_DEV:
        ARGS_DEV = LABS_GRUDADOS
    else:
        # Mesmo lab nas duas formas: o resto depois do -- é extra
        # do servidor, não o nome do lab de novo.
        ARGS_DEV = [LABS_GRUDADOS[0], *ARGS_DEV[1:]]

PECAS = [
    "src/cli",
    "src/core",
    "src/builders",
    "src/detect",
    "src/emit",
    "src/capture",
    "src/compare",
]
# Pacote único na raiz; tudo mora em src/.
PECAS_NODE = ["."]


def rodar(comando, cwd="."):
    """Roda e propaga a falha: retorno != 0 derruba o alvo."""
    print(f"$ {' '.join(comando)}" + (f"  (em {cwd})" if cwd != "." else ""))
    return subprocess.run(comando, check=False, cwd=cwd).returncode


_dependencias_prontas = False


def _manifests():
    """Manifests cobertos pelo bun install da raiz (workspaces).

    Peças e labs são workspaces do monorepo: um bun install na
    raiz instala tudo, dependência compartilhada uma vez só no
    node_modules da raiz — nada de node_modules repetido por lab.
    """
    return ["package.json"] + sorted(glob.glob("labs/*/package.json"))


def _impressao_dependencias():
    """Hash do bun.lock + manifests: mudou, node_modules tá velho."""
    resumo = hashlib.sha256()
    for caminho in ["bun.lock"] + _manifests():
        if os.path.isfile(caminho):
            with open(caminho, "rb") as arquivo:
                resumo.update(arquivo.read())
    return resumo.hexdigest()


def _dependencias_faltando():
    """Dependências declareds que não estão em nenhum node_modules."""
    faltando = []
    for manifest in _manifests():
        with open(manifest, encoding="utf-8") as arquivo:
            dados = json.load(arquivo)
        declareds = {
            **dados.get("dependencies", {}),
            **dados.get("devDependencies", {}),
        }
        pasta = os.path.dirname(manifest)
        for nome in declareds:
            partes = nome.split("/")
            candidatos = [
                os.path.join("node_modules", *partes),
                os.path.join(pasta, "node_modules", *partes),
            ]
            if not any(os.path.isdir(c) for c in candidatos):
                faltando.append(nome)
    return faltando


def garantir_dependencias(forcar=False):
    """bun install automático se node_modules falta ou tá velho.

    Sem isso, clone limpo quebra no tsc (@types/node sumido) —
    quem chama o scons não tem que lembrar de instalar antes.
    forcar=True roda o bun install sempre (scons install: deixar
    o briefingjs inteiro pronto, não só o que o carimbo acha).
    """
    global _dependencias_prontas
    if _dependencias_prontas and not forcar:
        return 0
    carimbo = os.path.join("node_modules", ".briefing-deps")
    impressao = _impressao_dependencias()
    atual = ""
    if os.path.isfile(carimbo):
        with open(carimbo, encoding="utf-8") as arquivo:
            atual = arquivo.read().strip()
    if not forcar and atual == impressao and not _dependencias_faltando():
        _dependencias_prontas = True
        return 0
    if not shutil.which("bun"):
        print("bun não encontrado no PATH — instale o bun pra continuar")
        return 1
    print("bun install em todo o briefingjs (peças + labs, workspaces)")
    codigo = rodar(["bun", "install"])
    if codigo:
        return codigo
    # bun install pode ter atualizado o lock; recalcula a impressão.
    with open(carimbo, "w", encoding="utf-8") as arquivo:
        arquivo.write(_impressao_dependencias())
    faltando = _dependencias_faltando()
    if faltando:
        print(f"bun install rodou mas continua faltando: {', '.join(faltando)}")
        return 1
    _dependencias_prontas = True
    return 0


def garantir_playwright():
    """Chromium do Playwright instalado pra captura renderizada.

    A verificação roda com navegador de verdade (retângulos reais); sem
    o browser baixado ela falha em vez de cair pra fetch. Clone
    limpo baixa sozinho, igual às dependências. No CI, --with-deps
    traz as libs do sistema.
    """
    codigo = garantir_dependencias()
    if codigo:
        return codigo
    checagem = subprocess.run(
        [
            "node",
            "-e",
            (
                "const {chromium}=require('playwright');"
                "const fs=require('fs');"
                "process.exit(fs.existsSync(chromium.executablePath())?0:1)"
            ),
        ],
        check=False,
        capture_output=True,
    )
    if checagem.returncode == 0:
        return 0
    binario = os.path.join("node_modules", ".bin", "playwright")
    if not os.path.isfile(binario):
        print("playwright não instalado — bun install não trouxe o pacote")
        return 1
    comando = [binario, "install", "chromium"]
    if os.environ.get("CI"):
        comando = [binario, "install", "--with-deps", "chromium"]
    print("Chromium do Playwright faltando — instalando pra verificação")
    return rodar(comando)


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


ALVOS = [
    ("help", "esta ajuda (também é o que roda sem alvo)"),
    (
        "check",
        (
            "estrutura das peças + qualidade (pre-commit completo,\n"
            "que inclui typecheck forte)"
        ),
    ),
    ("typecheck", "tsc strict em todos os pacotes TS"),
    (
        "test",
        (
            "testes TDD do modelo novo (descobertos em tests/ e\n"
            "tools/*.test.mjs; nenhum ainda = reporta e passa)"
        ),
    ),
    (
        "build-check",
        (
            "builda os labs e verifica o .txt e o .fig de\n"
            "cada um (seções, componentes, theme, VAZIO); sem\n"
            "rota roda em todos, com rota só naquele:\n"
            "scons build-check --tanstack ou scons build-check -- tanstack\n"
            "(aliases temporários: prova, validate)"
        ),
    ),
    ("lint", "biome check + prettier --check"),
    ("format", "biome check --write + prettier --write"),
    (
        "build",
        (
            "builda todas as peças (figma, builder, navegador,\n"
            "vscode, server); peça ainda vazia reporta e pula"
        ),
    ),
    (
        "install",
        (
            "builda e instala o pacote único na máquina: binário\n"
            "`briefingjs` em ~/.local/bin (PREFIX=... pra mudar),\n"
            "rodável de qualquer lugar — `briefingjs build <pasta>`"
        ),
    ),
    ("uninstall", "remove o que o install pôs"),
    (
        "dist",
        (
            "empacota artifacts em dist/ (zip do plugin figma, zip\n"
            "da extensão navegador, vsix do vscode, tarball do pacote)"
        ),
    ),
    ("deploy", "server no Cloudflare via wrangler (quando existir)"),
    ("clean", "remove dist/ e artifacts de build"),
    (
        "dev",
        (
            "serve um lab: scons dev --html, scons dev --tanstack\n"
            "ou scons dev -- html|tanstack|... (html via uv em\n"
            ":8000, outros pelo dev server da stack; argumento\n"
            "extra depois do -- vai pro servidor)"
        ),
    ),
]


def fazer_help(target, source, env):
    print("briefingjs — canivete suíço do repo (SCons)\n")
    print("Uso: scons [alvo]\n")
    for nome, descricao in ALVOS:
        linhas = descricao.split("\n")
        print(f"  {nome:<10} {linhas[0]}")
        for linha in linhas[1:]:
            print(f"  {'':<10} {linha}")
    print(
        "\nClone limpo funciona direto: alvo que precisa de dependência\n"
        "roda `bun install` sozinho antes, se faltar ou estiver velho."
    )
    return 0


def fazer_check(target, source, env):
    codigo = garantir_dependencias()
    if codigo:
        return codigo
    faltando = [
        p
        for p in PECAS + ["labs/html", "docs/SITE-DE-REFERENCIA.md"]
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
    for base in ["."]:
        for raiz, pastas, arquivos in os.walk(base):
            pastas[:] = [
                p
                for p in pastas
                if p
                not in (
                    "node_modules",
                    "dist",
                    "dist-test",
                    "lab",
                    ".git",
                    ".nuxt",
                    ".output",
                )
                and not p.startswith(".")
            ]
            for arquivo in arquivos:
                if arquivo.startswith("tsconfig") and arquivo.endswith(".json"):
                    achados.append(os.path.join(raiz, arquivo))
    return sorted(achados)


def fazer_typecheck(target, source, env):
    codigo = garantir_dependencias()
    if codigo:
        return codigo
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
    codigo = garantir_dependencias()
    if codigo:
        return codigo
    # TDD da refatoração componentes-primeiro: a suíte do modelo
    # antigo (tela por combinação) foi removida; teste novo entra
    # vermelho antes do código e é descoberto aqui sem editar o
    # SConstruct a cada commit.
    testes = sorted(
        glob.glob("tests/**/*.test.mjs", recursive=True) + glob.glob("tools/*.test.mjs")
    )
    if not testes:
        print("nenhum teste TDD ainda — suíte antiga removida na refatoração")
        return 0
    return rodar(["bun", "test", *testes])


def fazer_build(target, source, env):
    codigo = garantir_dependencias()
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
    # install deixa tudo pronto: bun install em todo o briefingjs
    # sempre, sem depender do carimbo.
    codigo = garantir_dependencias(forcar=True)
    if codigo:
        return codigo
    codigo = fazer_build(target, source, env)
    if codigo:
        return codigo
    destino = os.path.join(prefixo(), "share", "briefingjs")
    binario = os.path.join(prefixo(), "bin", "briefingjs")
    if os.path.isdir(destino):
        shutil.rmtree(destino)
    shutil.copytree("dist", os.path.join(destino, "dist"))
    for extra in ("package.json", "briefingjs.schema.json"):
        if os.path.isfile(extra):
            shutil.copy2(extra, os.path.join(destino, extra))
    # Dependências de runtime: sem elas junto, o binário instalado só
    # funciona dentro do repo. Copia TODAS as dependencies do
    # package.json e as transitivas delas, desreferenciado (bun linka
    # via symlink em .bun/) — lista fixa apodrece a cada dep nova.
    import json as _json

    with open("package.json", encoding="utf-8") as arquivo:
        fila = list(_json.load(arquivo).get("dependencies", {}))
    copiadas = set()
    while fila:
        nome = fila.pop()
        if nome in copiadas:
            continue
        origem = os.path.realpath(os.path.join("node_modules", nome))
        if not os.path.isdir(origem):
            # Transitiva pode morar ao lado da mãe no layout do bun.
            print(f"dependência de runtime ausente: {nome} — bun install não trouxe")
            return 1
        copiadas.add(nome)
        shutil.copytree(origem, os.path.join(destino, "node_modules", nome))
        manifesto = os.path.join(origem, "package.json")
        if os.path.isfile(manifesto):
            with open(manifesto, encoding="utf-8") as arquivo:
                transitivas = _json.load(arquivo).get("dependencies", {})
            for transitiva in transitivas:
                if transitiva not in copiadas:
                    # Resolve como o node resolveria a partir da mãe.
                    candidata = os.path.realpath(
                        os.path.join(os.path.dirname(origem), transitiva)
                    )
                    if os.path.isdir(candidata) and not os.path.isdir(
                        os.path.join("node_modules", transitiva)
                    ):
                        copiadas.add(transitiva)
                        shutil.copytree(
                            candidata,
                            os.path.join(destino, "node_modules", transitiva),
                        )
                    else:
                        fila.append(transitiva)
    os.makedirs(os.path.dirname(binario), exist_ok=True)
    with open(binario, "w", encoding="utf-8") as arquivo:
        arquivo.write(
            f'#!/bin/sh\nexec node "{os.path.join(destino, "dist", "src", "cli", "index.js")}" "$@"\n'
        )
    os.chmod(binario, 0o755)
    print(f"instalado: {binario} (pacote em {destino})")
    if os.path.dirname(binario) not in os.environ.get("PATH", "").split(":"):
        print(f"aviso: {os.path.dirname(binario)} não está no PATH")
    return rodar([binario, "--help"])


def fazer_uninstall(target, source, env):
    destino = os.path.join(prefixo(), "share", "briefingjs")
    binario = os.path.join(prefixo(), "bin", "briefingjs")
    if os.path.isdir(destino):
        shutil.rmtree(destino)
    if os.path.exists(binario):
        os.remove(binario)
    print(f"removido: {binario} e {destino}")
    return 0


def lab_tem_site(lab):
    # Script dev sozinho não é site: lab só com manifest
    # (vue-nuxt) ainda não tem página pra verificaçãor.
    pasta = os.path.join("labs", lab)
    return any(
        os.path.exists(os.path.join(pasta, caminho))
        for caminho in ("index.html", "src", "app", "pages")
    )


def fazer_build_check(target, source, env):
    codigo = garantir_dependencias()
    if codigo:
        return codigo
    # Uma compilação isolada impede que arquivos removidos de src/
    # sobrevivam em dist/ e sejam aceitos como emissão atual.
    with tempfile.TemporaryDirectory(
        prefix=".briefingjs-build-", dir=os.getcwd()
    ) as build_dir:
        codigo = rodar(
            ["node_modules/.bin/tsc", "-p", "tsconfig.json", "--outDir", build_dir]
        )
        if codigo:
            return codigo
        previous = os.environ.get("BRIEFINGJS_BUILD_DIR")
        os.environ["BRIEFINGJS_BUILD_DIR"] = build_dir
        try:
            return _fazer_build_check(target, source, env)
        finally:
            if previous is None:
                os.environ.pop("BRIEFINGJS_BUILD_DIR", None)
            else:
                os.environ["BRIEFINGJS_BUILD_DIR"] = previous


def _fazer_build_check(target, source, env):
    # Sem rota: prova em TODOS os labs com site. Com rota
    # (scons build-check --tanstack, -- tanstack ou -- labs/tanstack):
    # só aquele.
    # Lab ainda sem site pula reportando, igual peça vazia.
    if ARGS_DEV:
        pedido = ARGS_DEV[0].removeprefix("labs/").rstrip("/")
        if pedido not in labs():
            print(f"lab '{pedido}' não existe — labs: {', '.join(labs())}")
            return 1
        if not lab_tem_site(pedido):
            print(f"lab '{pedido}' ainda não tem site — nada pra verificar")
            return 1
        escolhidos = [pedido]
    else:
        escolhidos = []
        for lab in labs():
            if lab_tem_site(lab):
                escolhidos.append(lab)
            else:
                print(f"pula build-check: lab {lab} (ainda sem site)")
    # A verificação valida o builder compilado; builda antes pra não
    # validar binário velho.
    codigo = fazer_build(target, source, env)
    if codigo:
        return codigo
    codigo = garantir_playwright()
    if codigo:
        return codigo
    # Todos os labs rodam mesmo se um falhar: parar no primeiro
    # esconde o estado dos demais (achado de revisão). Falhas
    # acumulam e o retorno é o primeiro código de erro.
    failures = []
    for lab in escolhidos:
        # Builder sobe o dev server do lab: dependência instalada.
        if lab != "html":
            if not shutil.which("bun"):
                print("bun não encontrado no PATH — instale o bun pra continuar")
                failures.append((lab, 1))
                continue
            codigo = garantir_dependencias_lab(lab, os.path.join("labs", lab))
            if codigo:
                print(f"build-check do lab {lab} FALHOU (dependências)")
                failures.append((lab, codigo))
                continue
        codigo = rodar(["node", "tools/validate-proof.mjs", lab])
        if codigo:
            print(f"build-check do lab {lab} FALHOU")
            failures.append((lab, codigo))
    # Equivalência cruzada: mesmo site em html e tanstack tem que
    # gerar o mesmo front visível/semântico por tela/estado
    # (capture.states idêntico nos dois labs). Só quando os dois
    # estão entre os escolhidos — lab sozinho não força o outro —
    # e os dois passaram: com lab falhado a equivalência só
    # repetiria o erro sem informação nova.
    failed_labs = {lab for lab, _ in failures}
    if (
        "html" in escolhidos
        and "tanstack" in escolhidos
        and not {"html", "tanstack"} & failed_labs
    ):
        # Reusa os gabaritos que o validate-proof acabou de gerar
        # em export/<lab>: rebuildar os dois labs aqui duplicava
        # as 164 capturas e estourava o timeout de 30min do CI.
        codigo = rodar(
            [
                "node",
                "tools/lab-equivalence.mjs",
                "--skip-build",
                "--output-html",
                "export/html",
                "--output-tanstack",
                "export/tanstack",
            ]
        )
        if codigo:
            print("build-check: equivalência html×tanstack FALHOU")
            failures.append(("equivalencia", codigo))
    if failures:
        summary = ", ".join(f"{lab} (código {code})" for lab, code in failures)
        print(f"build-check FALHOU em: {summary}")
        return failures[0][1]
    print(f"build-check válido em {len(escolhidos)} lab(s): {', '.join(escolhidos)}")
    return 0


def fazer_lint(target, source, env):
    codigo = garantir_dependencias()
    if codigo:
        return codigo
    codigo = rodar(["./node_modules/.bin/biome", "check", "."])
    if codigo:
        return codigo
    return rodar(
        ["./node_modules/.bin/prettier", "--check", "**/*.{md,html,css,yaml,yml}"]
    )


def fazer_format(target, source, env):
    codigo = garantir_dependencias()
    if codigo:
        return codigo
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
    passos = []
    if os.path.isfile("extensions/browser/manifest.json"):
        passos.append(
            (
                [
                    "zip",
                    "-qr",
                    "../../dist/briefingjs-navegador.zip",
                    ".",
                    "-x",
                    "*.md",
                ],
                "extensions/browser",
                "dist/briefingjs-navegador.zip ok",
            )
        )
    else:
        print("pula dist navegador (ainda vazio)")
    if os.path.isfile("extensions/vscode/package.json"):
        passos.append(
            (
                [
                    "bun",
                    "x",
                    "@vscode/vsce",
                    "package",
                    "--out",
                    "../../dist/briefingjs-vscode.vsix",
                ],
                "extensions/vscode",
                "dist/briefingjs-vscode.vsix ok",
            )
        )
    else:
        print("pula dist vscode (ainda vazio)")
    if os.path.isfile("package.json"):
        passos.append(
            (
                ["bun", "pm", "pack", "--destination", "dist"],
                ".",
                "dist tarball do pacote ok",
            )
        )
    else:
        print("pula dist pacote (ainda vazio)")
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
    for base in ["."]:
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


def garantir_dependencias_lab(lab, pasta):
    """Dependências do lab = dependências do monorepo.

    Labs são workspaces: o bun install da raiz instala peças e
    todos os labs de uma vez, compartilhando o node_modules.
    Sem isso, `bun dev` num lab recém-clonado morre com
    "vite: comando não encontrado".
    """
    return garantir_dependencias()


def labs():
    return sorted(
        nome for nome in os.listdir("labs") if os.path.isdir(os.path.join("labs", nome))
    )


def fazer_dev(target, source, env):
    if not ARGS_DEV:
        print("uso: scons dev --<lab> ou scons dev -- <lab>")
        print(f"labs: {', '.join(labs())}")
        return 1
    lab, extras = ARGS_DEV[0], ARGS_DEV[1:]
    pasta = os.path.join("labs", lab)
    if not os.path.isdir(pasta):
        print(f"lab '{lab}' não existe — labs: {', '.join(labs())}")
        return 1
    if lab == "html":
        # HTML puro: servidor estático via uv, nada de python direto.
        if not shutil.which("uv"):
            print("uv não encontrado no PATH — instale o uv pra servir o lab html")
            return 1
        comando = [
            "uv",
            "run",
            "--no-project",
            "python",
            "-m",
            "http.server",
            "8000",
            "--directory",
            pasta,
            *extras,
        ]
        print("lab html em http://127.0.0.1:8000 (Ctrl+C pra parar)")
        codigo = rodar(comando)
        return 0 if codigo in (0, -2) else codigo
    scripts = scripts_da_peca(pasta)
    if "dev" not in scripts:
        print(
            f"lab '{lab}' ainda não tem site nem dev server "
            f"(sem script dev em {pasta}/package.json) — "
            "só html e tanstack servem por enquanto"
        )
        return 1
    if not shutil.which("bun"):
        print("bun não encontrado no PATH — instale o bun pra continuar")
        return 1
    codigo = garantir_dependencias_lab(lab, pasta)
    if codigo:
        return codigo
    print(f"lab {lab}: bun run dev (Ctrl+C pra parar)")
    codigo = rodar(["bun", "run", "dev", *extras], cwd=pasta)
    return 0 if codigo in (0, -2) else codigo


ajuda = alvo("help", fazer_help)
check = alvo("check", fazer_check)
typecheck = alvo("typecheck", fazer_typecheck)
test = alvo("test", fazer_test)
build_check = alvo("build-check", fazer_build_check)
# Alias temporário do nome antigo; o nome certo é build-check.
prova = alvo("prova", fazer_build_check)
validate = alvo("validate", fazer_build_check)
lint = alvo("lint", fazer_lint)
formatar = alvo("format", fazer_format)
build = alvo("build", fazer_build)
install = alvo("install", fazer_install)
uninstall = alvo("uninstall", fazer_uninstall)
dist = alvo("dist", fazer_dist)
deploy = alvo("deploy", fazer_deploy)
clean = alvo("clean", fazer_clean)
dev = alvo("dev", fazer_dev)

Default(ajuda)  # noqa: F821
