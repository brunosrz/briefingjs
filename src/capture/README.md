# Medição e servidor do aplicativo

`app-server.ts` oferece um ciclo de vida inicial para o servidor do próprio projeto. O chamador fornece explicitamente URL, códigos HTTP aceitos e, se necessário, comando, argumentos e diretório do aplicativo. A verificação usa `HEAD`, não segue redirects e não envia cookies ou credenciais. Uma resposta prova apenas que o endereço respondeu; identidade do servidor, sessão e conteúdo da rota permanecem não comprovados.

Ao anexar um servidor existente, `close` não encerra nenhum processo. Ao iniciar um comando, a rotina tenta encerrar o processo e, em sistemas POSIX, sinaliza seu grupo; cancelamento, timeout e falha de inicialização também acionam a limpeza. A árvore completa de processos continua marcada como não comprovada, especialmente para filhos que se desassociem ou no Windows. Logs do processo não são incorporados ao resultado. A URL não aceita usuário, senha, query ou fragmento.

Essa rotina ainda não detecta o comando ou a URL corretos, não recebe uma sessão autenticada e não está conectada ao navegador, ao builder nem à emissão. O comando `probe-app` apenas consulta um servidor já iniciado; não inicia nem encerra o aplicativo.
