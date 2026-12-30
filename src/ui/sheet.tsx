"use client";
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type LinkTo = { href: string; label: string };

type Props = {
  title: string;
  /** Pantallas anteriores en la ruta de navegación. */
  trail?: LinkTo[];
  action?: LinkTo | false;
  tools?: ReactNode;
  /** Ocupa el alto disponible y su contenido se desplaza por dentro; para listas. */
  fill?: boolean;
  children: ReactNode;
};

const Header = createContext<HTMLElement | null | undefined>(undefined);

export const useInSheet = () => useContext(Header) !== undefined;

/** Lleva botones y avisos al encabezado de la hoja; fuera de una hoja, los deja en su lugar. */
export function SheetActions({ children }: { children: ReactNode }) {
  const header = useContext(Header);
  if (header === undefined) return children;
  return header && createPortal(children, header);
}

/** Hoja: marco común de listas y formularios, con ruta y acciones siempre a la vista. */
export function Sheet({ title, trail = [], action, tools, fill, children }: Props) {
  const [header, setHeader] = useState<HTMLElement | null>(null);
  return (
    <section
      aria-label={title}
      className={`surface flex min-w-0 flex-col ${fill ? "min-h-96 flex-1" : "shrink-0 last:grow"}`}
    >
      <header
        className={`flex min-h-14 flex-wrap items-center gap-2 rounded-t-box border-b border-base-300 bg-base-100 px-4 py-2 ${fill ? "" : "sticky -top-3 z-20"}`}
      >
        <nav aria-label="Ruta de navegación" className="mr-auto min-w-0">
          <ol className="flex flex-wrap items-center gap-1.5 rounded-field border border-base-300 px-3 py-1.5 text-xs font-medium shadow-control">
            {trail.map((t) => (
              <li key={t.href} className="flex items-center gap-1.5">
                <Link href={t.href} className="hover:text-primary">
                  {t.label}
                </Link>
                <ChevronRight size={13} aria-hidden="true" />
              </li>
            ))}
            <li aria-current="page">
              <h1 className="font-semibold text-primary">{title}</h1>
            </li>
          </ol>
        </nav>
        {tools}
        {action && (
          <Link
            href={action.href}
            className={`btn btn-sm ${fill ? "btn-primary" : "btn-secondary"}`}
          >
            {fill && <Plus size={16} aria-hidden="true" />}
            {action.label}
          </Link>
        )}
        <div ref={setHeader} className="contents" />
      </header>
      <Header value={header}>{children}</Header>
    </section>
  );
}
