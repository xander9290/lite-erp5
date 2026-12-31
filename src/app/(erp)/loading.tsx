/** Aparece solo si la pantalla tarda, para no parpadear en cada cambio. */
export default function Loading() {
  return (
    <div role="status" className="appear-late surface flex min-h-96 flex-1 items-center justify-center">
      <span aria-label="Cargando" className="loading loading-lg loading-spinner text-primary" />
    </div>
  );
}
