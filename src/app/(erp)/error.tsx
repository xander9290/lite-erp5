"use client";
import { TriangleAlert } from "lucide-react";
import { Notice } from "@/ui/notice";

type Props = { error: unknown; retry: () => void };

export default function ErrorScreen({ error, retry }: Props) {
  // Identifica el error en el registro del servidor.
  const digest = error instanceof Error && "digest" in error && String(error.digest);
  return (
    <Notice
      icon={<TriangleAlert size={24} />}
      title="Algo salió mal"
      action={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => retry()}>
          Intentar de nuevo
        </button>
      }
    >
      No se pudo mostrar esta pantalla. Lo que ya estaba guardado no se perdió.
      {digest && <span className="mt-2 block text-xs opacity-70">Código: {digest}</span>}
    </Notice>
  );
}
