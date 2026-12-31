import type { ReactNode } from "react";

type Props = { icon: ReactNode; title: string; children: ReactNode; action: ReactNode };

/** Pantalla con un mensaje y una salida, para errores y páginas que no existen. */
export function Notice({ icon, title, children, action }: Props) {
  return (
    <section className="surface m-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
      <title>{`${title} · Lite ERP`}</title>
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-box bg-base-200 opacity-60"
      >
        {icon}
      </span>
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm">{children}</p>
      {action}
    </section>
  );
}
