"""Copy the actual runtime dependency graph, preserving Node resolution."""

import json
import os
import shutil
import sys
from pathlib import Path


def resolve_dependency(parent, name):
    directory = Path(parent).resolve()
    for ancestor in (directory, *directory.parents):
        candidate = ancestor / "node_modules" / name
        if candidate.is_dir():
            return candidate.resolve()
    raise FileNotFoundError(f"dependência de runtime ausente: {name} (de {parent})")


def copy_dependencies(source, destination):
    source = Path(source).resolve()
    destination = Path(destination)
    active = {}

    def copy_package(origin, target):
        origin = origin.resolve()
        if origin in active:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.symlink_to(
                os.path.relpath(active[origin], target.parent), target_is_directory=True
            )
            return
        shutil.copytree(
            origin,
            target,
            ignore=shutil.ignore_patterns("node_modules"),
            symlinks=False,
        )
        active[origin] = target
        try:
            visit(origin, target)
        finally:
            del active[origin]

    def visit(origin, target):
        with (origin / "package.json").open(encoding="utf-8") as file:
            manifest = json.load(file)
        dependencies = manifest.get("dependencies", {})
        optional = manifest.get("optionalDependencies", {})
        for name in sorted(set(dependencies) | set(optional)):
            try:
                resolved = resolve_dependency(origin, name)
            except FileNotFoundError:
                if name in optional:
                    continue
                raise
            copy_package(resolved, target / "node_modules" / name)

    visit(source, destination)


if __name__ == "__main__":
    try:
        copy_dependencies(sys.argv[1], sys.argv[2])
    except (OSError, ValueError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
