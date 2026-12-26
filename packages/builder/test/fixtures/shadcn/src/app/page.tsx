import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Trash2 } from "lucide-react";
import { Button } from "../components/ui/button";

export default function Page() {
  return (
    <main>
      <Button variant="destructive" size="sm">
        <Trash2 /> Excluir
      </Button>
      <Button>Salvar</Button>
      <Dialog.Root>
        <Dialog.Trigger>Abrir</Dialog.Trigger>
      </Dialog.Root>
      <ChevronDown />
    </main>
  );
}
