import { createFileRoute } from "@tanstack/react-router";
import { Pagina } from "../components/pagina";
import { type Idioma, idiomaDaUrl } from "../store";

// Idioma da URL resolvido no loader (servidor e cliente iguais):
// SSR já nasce no idioma certo, sem mismatch de hidratação
// (React #418) nem corrida com o editor pós-mount.
export const Route = createFileRoute("/")({
  loader: ({ location }): { idioma: Idioma } => ({
    idioma: idiomaDaUrl(location.searchStr) ?? "pt",
  }),
  component: Index,
});

function Index() {
  const { idioma } = Route.useLoaderData();
  return <Pagina idiomaInicial={idioma} />;
}
