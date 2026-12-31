import Link from "next/link";

type Item = { href: string; label: string; count?: number | string };

/** Botones a los registros relacionados, con cuántos hay. Los falsos se omiten. */
export function Related({ items }: { items: (Item | false | null | undefined)[] }) {
  const shown = items.filter((i) => !!i);
  if (!shown.length) return null;
  return (
    <nav aria-label="Relacionados" className="ml-auto flex flex-wrap gap-2">
      {shown.map(({ href, label, count }) => (
        <Link key={href} href={href} className="btn btn-secondary btn-sm">
          {label}
          {count !== undefined && (
            <span className="badge badge-soft badge-sm badge-primary tabular-nums">{count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
