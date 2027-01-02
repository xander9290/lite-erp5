"use client";
import { ChevronRight, Copy, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dropdown } from "./dropdown";
import { recallList } from "./list-memory";

type LinkTo = { href: string; label: string };

type Props = {
  title: string;
  /** Pantallas anteriores en la ruta de navegación. */
  trail?: LinkTo[];
  action?: LinkTo | false;
  /** En un registro ya creado: la pantalla para crear otro. */
  create?: string | false;
  tools?: ReactNode;
  /** La pantalla para crear una copia de este registro. */
  duplicate?: string | false;
  /** Acciones ocasionales, en el menú del engrane. */
  more?: ReactNode;
  /** Para listas: el contenido se encarga de su propio desplazamiento. */
  fill?: boolean;
  /** Etapas del documento y enlaces a lo relacionado, bajo el encabezado. */
  status?: ReactNode;
  children: ReactNode;
  /** Hojas relacionadas; se desplazan junto con el contenido. */
  below?: ReactNode;
};

const Header = createContext<HTMLElement | null | undefined>(undefined);

export const useInSheet = () => useContext(Header) !== undefined;

/** Para una ventana abierta desde el cuerpo de una hoja: su formulario no usa el encabezado. */
export const OutsideSheet = ({ children }: { children: ReactNode }) => (
  <Header value={undefined}>{children}</Header>
);

/** Lleva botones y avisos al encabezado de la hoja; fuera de una hoja, los deja en su lugar. */
export function SheetActions({ children }: { children: ReactNode }) {
  const header = useContext(Header);
  if (header === undefined) return children;
  return header && createPortal(children, header);
}

/**
 * Hoja: marco común de listas y formularios. Llena la pantalla y solo se desplaza su cuerpo,
 * para que ruta, acciones y etapas sigan a la vista. Dentro de otra, mide lo que su contenido.
 */
export function Sheet({
  title,
  trail = [],
  action,
  create,
  tools,
  duplicate,
  more,
  fill,
  status,
  children,
  below,
}: Props) {
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const nested = useInSheet();
  return (
    <section
      aria-label={title}
      className={`surface flex min-w-0 flex-col ${nested ? "shrink-0" : "min-h-96 flex-1"}`}
    >
      {/* React lo lleva al <head>: es el nombre de la pestaña. */}
      {!nested && <title>{`${title} · Lite ERP`}</title>}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-end gap-2 rounded-t-box border-b border-base-300 bg-base-100 px-4 py-2">
        <nav aria-label="Ruta de navegación" className="mr-auto min-w-0">
          <ol className="flex flex-wrap items-center gap-1.5 rounded-field border border-base-300 px-3 py-1.5 text-xs font-medium shadow-control">
            {trail.map((t) => (
              <li key={t.href} className="flex items-center gap-1.5">
                <Link href={recallList(t.href)} className="hover:text-primary">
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
        {create && (
          <Link href={create} className="btn btn-ghost btn-sm">
            <Plus size={15} aria-hidden="true" />
            Nuevo
          </Link>
        )}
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
        {(duplicate || more) && (
          <Dropdown
            end
            accessibleLabel="Más acciones"
            label={<Settings size={16} aria-hidden="true" />}
          >
            <div className="flex flex-col *:[.btn]:justify-start">
              {duplicate && (
                <Link href={duplicate} className="btn btn-ghost btn-sm">
                  <Copy size={15} aria-hidden="true" />
                  Duplicar
                </Link>
              )}
              {more}
            </div>
          </Dropdown>
        )}
      </header>
      {status && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-base-300 px-4 py-2">
          {status}
        </div>
      )}
      <Header value={header}>
        {fill || nested ? (
          children
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-b-box">
            {children}
            {below && (
              <div className="flex shrink-0 flex-col gap-3 border-t border-base-300 bg-base-200 p-3 empty:hidden">
                {below}
              </div>
            )}
          </div>
        )}
      </Header>
    </section>
  );
}
