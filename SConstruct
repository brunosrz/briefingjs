# makefig — tarefas do repo via SCons.
# Uso: scons [alvo]   (sem alvo: testes)

import os

env = Environment(ENV=os.environ)

testes = env.Command(
    "testes",
    [],
    "node --check packages/figma/code.js && node packages/figma/test-mock.js",
)
env.AlwaysBuild(testes)

qualidade = env.Command(
    "qualidade",
    [],
    "pre-commit run --all-files",
)
env.AlwaysBuild(qualidade)

Default(testes)
