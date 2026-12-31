"use client";
import type { ComponentProps } from "react";
import ErrorScreen from "./(erp)/error";

/** Errores fuera de las aplicaciones o en su propio menú. */
export default function RootError(props: ComponentProps<typeof ErrorScreen>) {
  return (
    <main className="flex min-h-dvh bg-base-200 p-3">
      <ErrorScreen {...props} />
    </main>
  );
}
