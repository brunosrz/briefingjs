import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
// Tipos do paraglide gerado: ver src/paraglide.d.ts.
import { m } from "../paraglide/messages.js";
import { useLab } from "../store";
import "../styles.css";
import geralCss from "../geral.css?url";
import playgroundCss from "../playground.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: m.titulo() },
      { name: "description", content: m.descricao() },
      { name: "theme-color", content: "#111113" },
      { name: "author", content: "Bruno Soares" },
      { property: "og:title", content: m.titulo() },
      { property: "og:description", content: m.descricao() },
      { property: "og:image", content: "/social-card.png" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&display=swap",
      },
      { rel: "stylesheet", href: geralCss },
      { rel: "stylesheet", href: playgroundCss },
    ],
  }),
  component: Root,
});

function Root() {
  const [queryClient] = useState(() => new QueryClient());
  // Estado salvo/?lang= só pós-hidratação: primeiro render do
  // cliente = SSR, sem mismatch de texto (React #418).
  useEffect(() => {
    void useLab.persist.rehydrate();
  }, []);
  return (
    <html lang="pt-BR" data-tema="escuro">
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <Outlet />
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  );
}

export type { ReactNode };
