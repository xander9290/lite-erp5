import NotFound from "./(erp)/not-found";

/** Direcciones que no existen: se muestran sin el menú. */
export default function UnknownPage() {
  return (
    <main className="flex min-h-dvh bg-base-200 p-3">
      <NotFound />
    </main>
  );
}
