import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  title: string;
  back?: { href: string; label: string };
  children: ReactNode;
};

/** Marco de las pantallas del chofer: una columna, con botones grandes para el celular. */
export function Screen({ title, back, children }: Props) {
  return (
    <div className="mx-auto flex w-full max-w-lg shrink-0 flex-col gap-3">
      <title>{`${title} · Lite ERP`}</title>
      {back && (
        <Link href={back.href} className="btn self-start btn-ghost">
          <ChevronLeft size={18} aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <h1 className="text-xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}
