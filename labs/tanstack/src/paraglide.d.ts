// O paraglide gera src/paraglide/messages.js no build (fora do
// git, sem tipos no checkout limpo). Esta declaração cobre só o
// que o __root.tsx usa — título e descrição do head, das
// mensagens em labs/tanstack/messages/*.json — pra não precisar
// de diretiva de supressão. Quando o gerado existe, ele vence.
declare module "*/paraglide/messages.js" {
  export const m: {
    titulo: () => string;
    descricao: () => string;
  };
}
