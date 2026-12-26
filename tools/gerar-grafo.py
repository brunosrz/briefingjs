#!/usr/bin/env python3
"""Gera o grafo real do playground a partir dos clones locais.

Lê a estrutura de verdade dos repositórios (apps, pacotes,
workspaces, crates, módulos de ``src``/``backend``/``frontend``,
páginas HTML) e emite um JSON versionado que o lab HTML
consome na aba Grafo. Nada aqui roda no site: é uma ferramenta
manual, rodada na máquina de quem tem os clones, e o resultado
(``labs/html/grafo.json``) é commitado junto.

Uso (na raiz do briefing, clones irmãos em ``~/workspace``):

    python3 tools/gerar-grafo.py

Caminhos fora do padrão, um por repo:

    python3 tools/gerar-grafo.py \\
        --repo vectora=/caminho/do/vectora \\
        --repo ability=/caminho/do/AbilitySystem

Repo sem clone local entra como nó sem filhos, marcado
``ausente: true`` — o site mostra o nó e avisa, em vez de
inventar estrutura. Só biblioteca padrão do Python.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

VERSAO = 1
MAX_FILHOS = 28
PROFUNDIDADE_MAX = 4  # repo=0 ... módulo dentro de módulo=4

# Catálogo dos repos do ecossistema: descrição curada (a mesma do
# site) e onde procurar o clone, relativo à raiz de clones.
REPOS = [
    {
        "id": "vectora",
        "nome": "Vectora",
        "link": "https://github.com/vectora-company/vectora",
        "caminhos": ["vectora/vectora", "vectora"],
        "pt": "Produto principal: runtimes de agentes e workbench de desenvolvimento.",
        "en": "Main product: agent runtimes and a development workbench.",
    },
    {
        "id": "vectora-bot",
        "nome": "Vectora Bot",
        "link": "https://github.com/vectora-company/vectora-bot",
        "caminhos": ["vectora/vectora-bot", "vectora-bot"],
        "pt": "Agente self-hosted pra GitHub, WhatsApp, Slack, Discord e Telegram.",
        "en": "Self-hosted agent for GitHub, WhatsApp, Slack, Discord and Telegram.",
    },
    {
        "id": "engine",
        "nome": "engine",
        "link": "https://github.com/vectora-company/engine",
        "caminhos": ["vectora/engine", "engine"],
        "pt": "Motor do Vectora: núcleo Rust compartilhado, com bindings Python e TypeScript.",
        "en": "Vectora's engine: a shared Rust core with Python and TypeScript bindings.",
    },
    {
        "id": "briefing",
        "nome": "briefing",
        "link": "https://github.com/brunosrz/briefingjs",
        "caminhos": ["briefing"],
        "pt": "Código ⇄ Figma: plugin, builder, extensão de navegador e VS Code.",
        "en": "Code ⇄ Figma: plugin, builder, browser extension and VS Code extension.",
    },
    {
        "id": "bau-de-berries",
        "nome": "bau-de-berries",
        "link": "https://github.com/brunosrz/bau-de-berries",
        "caminhos": ["bau-de-berries"],
        "pt": "Rede social de grupo de dev de jogos, futura loja de jogos e assets.",
        "en": "Social network for a game dev group, future game and asset store.",
    },
    {
        "id": "hotel",
        "nome": "hotel",
        "link": "https://github.com/brunosrz/hotel",
        "caminhos": ["hotel"],
        "pt": "Redesign do site do Casa Grande Hotel: HTML/CSS responsivo a partir do Figma, com SEO completo.",
        "en": "Redesign of the Casa Grande Hotel website: responsive HTML/CSS from Figma, with complete SEO.",
    },
    {
        "id": "ability",
        "nome": "AbilitySystem",
        "link": "https://github.com/brunosrz/AbilitySystem",
        "caminhos": ["AbilitySystem", "ability-system"],
        "pt": "Framework open source, orientado a dados, para Godot 4.x em C++ e GDExtension: hierarquia de tags, fases de habilidades e predição multiplayer.",
        "en": "Open source, data-oriented framework for Godot 4.x in C++ and GDExtension: tag hierarchy, ability phases and multiplayer prediction.",
    },
    {
        "id": "zyris",
        "nome": "ZyrisEngine",
        "link": "https://github.com/brunosrz/ZyrisEngine",
        "caminhos": ["ZyrisEngine", "zyris-engine"],
        "pt": "Engine open source, fork curado da Godot: sistemas integrados de produção, com o AbilitySystem como módulo nativo.",
        "en": "Open source engine, a curated Godot fork: integrated production systems, with AbilitySystem as a native module.",
    },
]

IGNORAR = {
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "dist",
    "dist-test",
    "target",
    ".next",
    ".turbo",
    ".output",
    ".vercel",
    "__pycache__",
    ".venv",
    "venv",
    "vendor",
    "thirdparty",
    "godot-cpp",
    "out",
    "build",
    "coverage",
    ".cache",
    "tmp",
    ".idea",
    ".vscode",
}

LINGUAGENS = {
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".mts": "TypeScript",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".mjs": "JavaScript",
    ".cjs": "JavaScript",
    ".py": "Python",
    ".rs": "Rust",
    ".go": "Go",
    ".gd": "GDScript",
    ".cpp": "C++",
    ".cc": "C++",
    ".cxx": "C++",
    ".hpp": "C++",
    ".h": "C/C++",
    ".c": "C",
    ".html": "HTML",
    ".css": "CSS",
    ".less": "Less",
    ".scss": "SCSS",
    ".svelte": "Svelte",
    ".vue": "Vue",
    ".sql": "SQL",
    ".graphql": "GraphQL",
    ".sh": "Shell",
}

# Pastas que são "áreas" de um repo/pacote quando existem.
AREAS = [
    "frontend",
    "backend",
    "backend-rust",
    "protocol",
    "server",
    "addons",
    "demo",
    "gdextension",
    "components",
    "lib",
    "hooks",
    "routes",
    "features",
    "screens",
    "state",
    "view",
    "platform",
    "modules",
    "utils",
    "tools",
    "skills",
    "messages",
    # Áreas de engine (Zyris, fork da Godot).
    "core",
    "scene",
    "servers",
    "drivers",
    "editor",
    "main",
]
# Pastas-contêiner: viram área e os filhos são os itens dentro.
CONTEINERES = {
    "apps": "app",
    "packages": "pacote",
    "crates": "crate",
    "labs": "labs",
    "bindings": "binding",
    "modules": "modulo",
}
# Nunca viram nó (teste, asset, doc, config).
FORA = {
    "tests",
    "test",
    "__tests__",
    "e2e",
    "docs",
    "doc",
    "public",
    "assets",
    "scripts",
    "fixtures",
    "prints",
    "fonts",
    "images",
    "imagens",
    "css-exemplos",
    "benchmarks",
    "patches",
    "docker",
    "deploy",
    "jest",
    "lexicons",
    "native",
    "plugins",
    "api",
}


def slug(texto: str) -> str:
    texto = re.sub(r"[^a-zA-Z0-9]+", "-", texto).strip("-").lower()
    return texto or "no"


class Contador:
    """Conta arquivos de código por pasta, com cache (uma passada)."""

    def __init__(self) -> None:
        self.cache: dict[Path, Counter[str]] = {}

    def contar(self, caminho: Path) -> Counter[str]:
        if caminho in self.cache:
            return self.cache[caminho]
        total: Counter[str] = Counter()
        self.cache[caminho] = total  # corta ciclo de symlink
        try:
            entradas = list(os.scandir(caminho))
        except OSError:
            return total
        for entrada in entradas:
            nome = entrada.name
            if nome in IGNORAR or nome.startswith("."):
                continue
            if entrada.is_dir(follow_symlinks=False):
                total.update(self.contar(Path(entrada.path)))
            elif entrada.is_file(follow_symlinks=False):
                linguagem = LINGUAGENS.get(Path(nome).suffix.lower())
                if linguagem and ".test." not in nome and ".spec." not in nome:
                    total[linguagem] += 1
        return total


def ler_json(caminho: Path) -> dict:
    try:
        dados = json.loads(caminho.read_text(encoding="utf-8"))
        return dados if isinstance(dados, dict) else {}
    except (OSError, ValueError):
        return {}


def descricao_readme(pasta: Path) -> str | None:
    for nome in ("README.md", "readme.md", "README.pt.md"):
        arquivo = pasta / nome
        if not arquivo.is_file():
            continue
        try:
            linhas = arquivo.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            return None
        for linha in linhas:
            texto = linha.strip()
            if not texto or texto.startswith(("#", "!", "[", "<", "|", "-", ">", "`")):
                continue
            texto = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", texto)
            texto = texto.replace("**", "").replace("`", "").strip()
            if len(texto) >= 20:
                return texto[:220]
        return None
    return None


def descricao_pacote(pasta: Path) -> tuple[str | None, str | None]:
    """(nome do pacote, descrição) de package.json ou Cargo.toml."""
    pacote = ler_json(pasta / "package.json")
    if pacote:
        nome = pacote.get("name")
        desc = pacote.get("description")
        return (
            nome if isinstance(nome, str) else None,
            desc if isinstance(desc, str) and desc.strip() else None,
        )
    cargo = pasta / "Cargo.toml"
    if cargo.is_file():
        try:
            texto = cargo.read_text(encoding="utf-8", errors="replace")
        except OSError:
            return None, None
        secao = re.search(r"\[package\](.*?)(?:\n\[|\Z)", texto, re.DOTALL)
        bloco = secao.group(1) if secao else texto
        nome = re.search(r'^name\s*=\s*"([^"]+)"', bloco, re.MULTILINE)
        desc = re.search(r'^description\s*=\s*"([^"]+)"', bloco, re.MULTILINE)
        return (nome.group(1) if nome else None, desc.group(1) if desc else None)
    return None, None


def dependencias_declaradas(pasta: Path) -> set[str]:
    """Nomes de dependências declaradas em package.json/Cargo.toml."""
    nomes: set[str] = set()
    pacote = ler_json(pasta / "package.json")
    for campo in ("dependencies", "devDependencies", "peerDependencies"):
        deps = pacote.get(campo)
        if isinstance(deps, dict):
            nomes.update(deps.keys())
    cargo = pasta / "Cargo.toml"
    if cargo.is_file():
        try:
            texto = cargo.read_text(encoding="utf-8", errors="replace")
        except OSError:
            texto = ""
        for secao in re.finditer(
            r"\[(?:dependencies|dev-dependencies|build-dependencies)\](.*?)(?:\n\[|\Z)",
            texto,
            re.DOTALL,
        ):
            for linha in secao.group(1).splitlines():
                achado = re.match(r"^([A-Za-z0-9_-]+)\s*=", linha.strip())
                if achado:
                    nomes.add(achado.group(1))
    return nomes


def subpastas(pasta: Path) -> list[Path]:
    try:
        return sorted(
            (
                Path(e.path)
                for e in os.scandir(pasta)
                if e.is_dir(follow_symlinks=False)
                and e.name not in IGNORAR
                and not e.name.startswith(".")
            ),
            key=lambda p: p.name.lower(),
        )
    except OSError:
        return []


def arquivos_codigo(pasta: Path) -> list[Path]:
    try:
        return sorted(
            (
                Path(e.path)
                for e in os.scandir(pasta)
                if e.is_file(follow_symlinks=False)
                and Path(e.name).suffix.lower() in LINGUAGENS
                and ".test." not in e.name
                and ".spec." not in e.name
            ),
            key=lambda p: p.name.lower(),
        )
    except OSError:
        return []


class Gerador:
    def __init__(self) -> None:
        self.nos: dict[str, dict] = {}
        self.contador = Contador()
        # nome de pacote/crate -> id do nó, pra resolver dependência
        self.por_pacote: dict[str, str] = {}
        self.deps_brutas: dict[str, set[str]] = {}

    def adicionar(
        self,
        id_no: str,
        nome: str,
        tipo: str,
        pai: str | None,
        pasta: Path | None,
        repo: dict,
        caminho_rel: str = "",
        descricao: dict | None = None,
    ) -> dict:
        if id_no in self.nos:
            return self.nos[id_no]
        contagem = self.contador.contar(pasta) if pasta else Counter()
        pacote, desc_pacote = descricao_pacote(pasta) if pasta else (None, None)
        if descricao is None and desc_pacote:
            descricao = {"pt": desc_pacote, "en": desc_pacote}
        if descricao is None and pasta and tipo in ("app", "pacote", "crate", "labs"):
            readme = descricao_readme(pasta)
            if readme:
                descricao = {"pt": readme, "en": readme}
        link = repo["link"]
        if caminho_rel:
            link = f"{link}/tree/{repo.get('branch', 'main')}/{caminho_rel}"
        no = {
            "id": id_no,
            "nome": nome,
            "tipo": tipo,
            "pai": pai,
            "filhos": [],
            "caminho": caminho_rel,
            "link": link,
            "arquivos": sum(contagem.values()),
            "linguagens": [
                {"nome": nome_lang, "arquivos": qtd}
                for nome_lang, qtd in contagem.most_common(3)
            ],
        }
        if descricao:
            no["descricao"] = descricao
        if pacote:
            no["pacote"] = pacote
            self.por_pacote[pacote] = id_no
        if pasta:
            deps = dependencias_declaradas(pasta)
            if deps:
                self.deps_brutas[id_no] = deps
        self.nos[id_no] = no
        if pai and pai in self.nos:
            self.nos[pai]["filhos"].append(id_no)
        return no

    def filhos_de(
        self, pasta: Path, id_pai: str, repo: dict, rel: str, profundidade: int
    ) -> None:
        """Descobre os filhos reais de uma pasta e recursa."""
        if profundidade >= PROFUNDIDADE_MAX:
            return
        candidatos: list[tuple[Path, str, str]] = []  # pasta, tipo, nome
        vistos: set[Path] = set()

        def propor(caminho: Path, tipo: str, nome: str | None = None) -> None:
            if caminho in vistos or not caminho.is_dir():
                return
            if (
                sum(self.contador.contar(caminho).values()) == 0
                and tipo != "labs"
                and caminho.name != "server"
            ):
                return
            vistos.add(caminho)
            candidatos.append((caminho, tipo, nome or caminho.name))

        nomes = {p.name: p for p in subpastas(pasta)}

        # Contêineres (apps/, packages/, crates/, labs/, bindings/)
        # viram área; os itens de dentro são os filhos dela.
        for conteiner, tipo_item in CONTEINERES.items():
            if conteiner in nomes and subpastas(nomes[conteiner]):
                area_id = f"{id_pai}/{slug(conteiner)}"
                self.adicionar(
                    area_id,
                    conteiner,
                    "area",
                    id_pai,
                    nomes[conteiner],
                    repo,
                    f"{rel}{conteiner}",
                )
                itens = [p for p in subpastas(nomes[conteiner]) if p.name not in FORA]
                itens.sort(key=lambda p: -sum(self.contador.contar(p).values()))
                for item in itens[:MAX_FILHOS]:
                    item_id = f"{area_id}/{slug(item.name)}"
                    self.adicionar(
                        item_id,
                        item.name,
                        tipo_item,
                        area_id,
                        item,
                        repo,
                        f"{rel}{conteiner}/{item.name}",
                    )
                    self.filhos_de(
                        item,
                        item_id,
                        repo,
                        f"{rel}{conteiner}/{item.name}/",
                        profundidade + 2,
                    )
                vistos.add(nomes[conteiner])

        # Áreas conhecidas (frontend, backend, components, lib...)
        for area in AREAS:
            if area in nomes and nomes[area] not in vistos:
                propor(nomes[area], "area")

        # src/: subpastas são módulos; arquivos soltos viram módulo
        # por arquivo (poucos) ou agrupados pelo prefixo (muitos,
        # ex.: discord-*, slack-*, panel-* no vectora-bot).
        if "src" in nomes and nomes["src"] not in vistos:
            src = nomes["src"]
            modulos = [p for p in subpastas(src) if p.name not in FORA]
            soltos = arquivos_codigo(src)
            if modulos and len(soltos) <= 12:
                for modulo in modulos:
                    propor(modulo, "modulo")
            elif soltos:
                grupos: dict[str, list[Path]] = {}
                for arquivo in soltos:
                    base = arquivo.name.split(".")[0]
                    prefixo = base.split("-")[0].split("_")[0]
                    grupos.setdefault(prefixo, []).append(arquivo)
                if len(soltos) <= 20 and len(grupos) >= len(soltos) - 2:
                    for arquivo in soltos:
                        nome = arquivo.name.rsplit(".", 1)[0]
                        arq_id = f"{id_pai}/{slug(nome)}"
                        no = self.adicionar(
                            arq_id,
                            nome,
                            "modulo",
                            id_pai,
                            None,
                            repo,
                            f"{rel}src/{arquivo.name}",
                        )
                        no["arquivos"] = 1
                        linguagem = LINGUAGENS.get(arquivo.suffix.lower())
                        no["linguagens"] = (
                            [{"nome": linguagem, "arquivos": 1}] if linguagem else []
                        )
                else:
                    for prefixo, arquivos in sorted(grupos.items()):
                        grupo_id = f"{id_pai}/{slug(prefixo)}"
                        no = self.adicionar(
                            grupo_id,
                            prefixo,
                            "modulo",
                            id_pai,
                            None,
                            repo,
                            f"{rel}src",
                        )
                        no["arquivos"] = len(arquivos)
                        contagem = Counter(
                            LINGUAGENS[a.suffix.lower()]
                            for a in arquivos
                            if a.suffix.lower() in LINGUAGENS
                        )
                        no["linguagens"] = [
                            {"nome": n, "arquivos": q}
                            for n, q in contagem.most_common(3)
                        ]
                        no["arquivos_lista"] = [a.name for a in arquivos][:12]
                for modulo in modulos:
                    propor(modulo, "modulo")
            vistos.add(src)

        # Site HTML puro (hotel): páginas da raiz + folhas de estilo.
        paginas = sorted(pasta.glob("*.html"))
        if len(paginas) >= 3 and profundidade == 0:
            area_id = f"{id_pai}/paginas"
            self.adicionar(area_id, "páginas", "area", id_pai, None, repo, rel)
            area = self.nos[area_id]
            area["arquivos"] = len(paginas)
            area["linguagens"] = [{"nome": "HTML", "arquivos": len(paginas)}]
            for pagina in paginas[:MAX_FILHOS]:
                nome = pagina.name.removesuffix(".html")
                no = self.adicionar(
                    f"{area_id}/{slug(nome)}",
                    nome,
                    "pagina",
                    area_id,
                    None,
                    repo,
                    f"{rel}{pagina.name}",
                )
                no["arquivos"] = 1
                no["linguagens"] = [{"nome": "HTML", "arquivos": 1}]
            if "css" in nomes:
                propor(nomes["css"], "area")

        # Dentro de área/pacote, toda subpasta com código é módulo
        # (backend/chat, frontend/lib/stores, ...). Na raiz do repo
        # vale só área/contêiner conhecidos, pra não virar bagunça.
        if profundidade >= 1 or (pasta / "__init__.py").is_file():
            for sub in subpastas(pasta):
                if (
                    sub.name not in FORA
                    and sub.name not in CONTEINERES
                    and sub not in vistos
                ):
                    propor(sub, "modulo")

        candidatos.sort(key=lambda c: -sum(self.contador.contar(c[0]).values()))
        for caminho, tipo, nome in candidatos[:MAX_FILHOS]:
            filho_id = f"{id_pai}/{slug(nome)}"
            rel_filho = f"{rel}{caminho.name}"
            # Módulo direto de src/ mora em src/<nome>, não na raiz.
            if caminho.parent.name == "src" and "src" in nomes:
                rel_filho = f"{rel}src/{caminho.name}"
            self.adicionar(filho_id, nome, tipo, id_pai, caminho, repo, rel_filho)
            self.filhos_de(caminho, filho_id, repo, f"{rel_filho}/", profundidade + 1)


def branch_do_clone(pasta: Path) -> str:
    head = pasta / ".git" / "HEAD"
    try:
        texto = head.read_text(encoding="utf-8").strip()
    except OSError:
        return "main"
    prefixo = "ref: refs/heads/"
    return texto.removeprefix(prefixo) if texto.startswith(prefixo) else "main"


def gerar(raiz_clones: Path, sobrescritas: dict[str, Path]) -> dict:
    gerador = Gerador()
    hub = {
        "id": "brunosrz",
        "nome": "brunosrz",
        "tipo": "hub",
        "pai": None,
        "filhos": [],
        "caminho": "",
        "link": "https://github.com/brunosrz",
        "arquivos": 0,
        "linguagens": [],
        "descricao": {
            "pt": "Marca e laboratório: portfólio, open source e produtos. Clique num repo pra dar zoom na estrutura real dele.",
            "en": "Brand and lab: portfolio, open source and products. Click a repo to zoom into its real structure.",
        },
    }
    gerador.nos["brunosrz"] = hub
    relatorio = []
    for repo in REPOS:
        pasta = sobrescritas.get(repo["id"])
        if pasta is None:
            for candidato in repo["caminhos"]:
                tentativa = raiz_clones / candidato
                # O briefing é este repo: a raiz de clones é o pai dele.
                if tentativa.is_dir() and (tentativa / ".git").exists():
                    pasta = tentativa
                    break
        repo = dict(repo)
        if pasta is not None and pasta.is_dir():
            repo["branch"] = branch_do_clone(pasta)
            no = gerador.adicionar(
                repo["id"],
                repo["nome"],
                "repo",
                "brunosrz",
                pasta,
                repo,
                "",
                {"pt": repo["pt"], "en": repo["en"]},
            )
            gerador.filhos_de(pasta, repo["id"], repo, "", 0)
            relatorio.append(f"{repo['id']}: {pasta} ({no['arquivos']} arquivos)")
        else:
            no = gerador.adicionar(
                repo["id"],
                repo["nome"],
                "repo",
                "brunosrz",
                None,
                repo,
                "",
                {"pt": repo["pt"], "en": repo["en"]},
            )
            no["ausente"] = True
            relatorio.append(f"{repo['id']}: SEM CLONE (nó sem filhos)")

    hub["arquivos"] = sum(gerador.nos[filho]["arquivos"] for filho in hub["filhos"])
    contagem_hub: Counter[str] = Counter()
    for filho in hub["filhos"]:
        for lang in gerador.nos[filho]["linguagens"]:
            contagem_hub[lang["nome"]] += lang["arquivos"]
    hub["linguagens"] = [
        {"nome": n, "arquivos": q} for n, q in contagem_hub.most_common(3)
    ]

    # Dependências reais entre pacotes/crates do ecossistema.
    arestas = []
    for id_no, deps in sorted(gerador.deps_brutas.items()):
        for dep in sorted(deps):
            alvo = gerador.por_pacote.get(dep)
            if alvo and alvo != id_no:
                arestas.append({"de": id_no, "para": alvo, "tipo": "depende"})
    # Relações entre repos que o código confirma (binding da engine
    # consumido pelo bot e pelo desktop; briefing nasce do plugin).
    for de, para in (("vectora-bot", "engine"), ("vectora", "engine")):
        if de in gerador.nos and para in gerador.nos:
            arestas.append({"de": de, "para": para, "tipo": "relaciona"})
    # AbilitySystem tem duas distribuições (README dos dois repos):
    # plugin GDExtension pro Godot comum e módulo nativo dentro do
    # Zyris (modules/ability_system). A aresta aponta pro módulo
    # quando ele existe no clone; sem clone do Zyris, pro repo.
    if "ability" in gerador.nos and "zyris" in gerador.nos:
        alvo = "zyris/modules/ability-system"
        if alvo not in gerador.nos:
            alvo = "zyris"
        arestas.append({"de": "ability", "para": alvo, "tipo": "relaciona"})

    return {
        "versao": VERSAO,
        "geradoEm": datetime.now(UTC).strftime("%Y-%m-%d"),
        "fonte": "tools/gerar-grafo.py (clones locais, rodado manualmente)",
        "raiz": "brunosrz",
        "nos": list(gerador.nos.values()),
        "arestas": arestas,
        "_relatorio": relatorio,
    }


def main() -> int:
    raiz_repo = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--raiz",
        type=Path,
        default=raiz_repo.parent,
        help="pasta onde moram os clones (padrão: pai do briefing)",
    )
    parser.add_argument(
        "--saida",
        type=Path,
        default=raiz_repo / "labs" / "html" / "grafo.json",
        help="onde gravar o JSON (padrão: labs/html/grafo.json)",
    )
    parser.add_argument(
        "--repo",
        action="append",
        default=[],
        metavar="ID=CAMINHO",
        help="caminho do clone de um repo (repetível)",
    )
    args = parser.parse_args()
    sobrescritas: dict[str, Path] = {}
    for item in args.repo:
        if "=" not in item:
            parser.error(f"--repo espera ID=CAMINHO, veio: {item}")
        id_repo, caminho = item.split("=", 1)
        sobrescritas[id_repo.strip()] = Path(caminho).expanduser()

    dados = gerar(args.raiz.expanduser(), sobrescritas)
    relatorio = dados.pop("_relatorio")
    args.saida.parent.mkdir(parents=True, exist_ok=True)
    args.saida.write_text(
        json.dumps(dados, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    for linha in relatorio:
        print(linha)
    print(
        f"grafo: {len(dados['nos'])} nós, {len(dados['arestas'])} arestas "
        f"-> {args.saida}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
