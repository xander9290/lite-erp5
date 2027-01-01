"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ActionResult } from "@/core/action";
import { leave } from "@/ui/leave-warning";
import { switchBranch, switchCompany } from "../actions";

type Item = { id: string; name: string };
type Props<I = Item> = { items: I[]; current: string };

function Switcher({
  label,
  items,
  current,
  run,
  next,
}: Props & {
  label: string;
  run: (id: string) => Promise<ActionResult>;
  /** A dónde ir después; sin destino se queda en la pantalla, ya actualizada. */
  next: (id: string) => string | undefined;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={label}
      className="select select-sm w-auto max-w-48"
      value={current}
      disabled={pending}
      onChange={(e) => {
        const id = e.target.value;
        leave(() =>
          start(async () => {
            await run(id);
            const href = next(id);
            if (href) router.push(href);
          }),
        );
      }}
    >
      {items.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name}
        </option>
      ))}
    </select>
  );
}

/** El registro abierto no existe en la otra empresa: lleva a su lista, si ahí tiene permiso. */
export function CompanySwitcher(props: Props<Item & { sections: string[] }>) {
  const next = (id: string) =>
    props.items
      .find((i) => i.id === id)!
      .sections.filter((s) => `${location.pathname}/`.startsWith(`${s}/`))
      .sort((a, b) => b.length - a.length)[0] ?? "/";
  return <Switcher {...props} label="Empresa activa" run={switchCompany} next={next} />;
}

/** Deja la pantalla abierta; solo quita de la lista el filtro de otra sucursal y la página. */
export function BranchSwitcher(props: Props) {
  const next = () => {
    const query = new URLSearchParams(location.search);
    if (!query.has("sucursal") && !query.has("page")) return;
    query.delete("sucursal");
    query.delete("page");
    return `${location.pathname}?${query}`;
  };
  return <Switcher {...props} label="Sucursal activa" run={switchBranch} next={next} />;
}
