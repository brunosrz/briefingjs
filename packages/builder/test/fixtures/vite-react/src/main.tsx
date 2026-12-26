import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

function Card({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <article className="flex flex-col gap-2 rounded-2xl bg-white p-4">
      <h2 className="text-lg font-bold text-verde">{titulo}</h2>
      <p className="text-sm">{texto}</p>
      <button
        type="button"
        className="rounded-full bg-dourado px-4 py-2 font-semibold text-verde"
      >
        Reservar
      </button>
    </article>
  );
}

function App() {
  return (
    <main className="min-h-screen bg-creme p-6">
      <h1 className="text-2xl font-bold uppercase text-verde">
        Cantos da Canastra
      </h1>
      <section className="grid grid-cols-3 gap-4">
        <Card titulo="Subida da Serra" texto="Chapadão e mirantes." />
        <Card titulo="Cachoeiras" texto="Poços de água clara." />
        <Card titulo="Trilha de Moto" texto="Estrada de terra." />
      </section>
    </main>
  );
}

const raiz = document.getElementById("root");
if (raiz)
  createRoot(raiz).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
