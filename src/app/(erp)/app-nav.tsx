"use client";
import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Dropdown } from "@/ui/dropdown";
import { forgetLists, recallList } from "@/ui/list-memory";
import type { App, MenuItem } from "./apps";

/** Menús de la aplicación abierta. */
export function AppNav({ apps }: { apps: App[] }) {
  const pathname = usePathname();
  // La más específica: la factura global está dentro de las facturas.
  const current = apps
    .flatMap((a) => a.items)
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .reduce<MenuItem | undefined>(
      (a, b) => (a && a.href.length > b.href.length ? a : b),
      undefined,
    );
  const isActive = (i: MenuItem) => i === current;
  const app = apps.find((a) => a.items.some(isActive));
  // Lo buscado se conserva hasta salir de la aplicación.
  useEffect(() => forgetLists, [app?.name]);
  if (!app) return null;
  const groups = [...new Set(app.items.flatMap((i) => i.group ?? []))];
  const links = (items: MenuItem[]) => (
    <ul>
      {items.map((i) => (
        <li key={i.href}>
          <Link
            href={recallList(i.href, pathname)}
            aria-current={isActive(i) ? "page" : undefined}
            className={`block rounded-field px-3 py-2 text-sm font-medium hover:bg-primary hover:text-primary-content ${isActive(i) ? "bg-primary/10 text-primary" : ""}`}
          >
            {i.label}
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <nav aria-label={`Navegación de ${app.name}`}>
      <div className="lg:hidden">
        <Dropdown
          label={
            <>
              <Menu size={16} aria-hidden="true" />
              {app.name}
            </>
          }
        >
          {links(app.items.filter((i) => !i.group))}
          {groups.map((group) => (
            <div key={group}>
              <p className="px-3 pt-2 text-xs font-semibold text-base-content/70">{group}</p>
              {links(app.items.filter((i) => i.group === group))}
            </div>
          ))}
        </Dropdown>
      </div>
      <ul className="hidden items-center gap-1 lg:flex">
        {/* No se repite si una pantalla se llama igual. */}
        {app.items.every((i) => i.label !== app.name) && (
          <li className="px-2 text-sm font-semibold">{app.name}</li>
        )}
        {app.items
          .filter((i) => !i.group)
          .map((i) => (
            <li key={i.href}>
              <Link
                href={recallList(i.href, pathname)}
                aria-current={isActive(i) ? "page" : undefined}
                className="btn btn-ghost btn-sm"
              >
                {i.label}
              </Link>
            </li>
          ))}
        {groups.map((group) => {
          const items = app.items.filter((i) => i.group === group);
          return (
            <li key={group}>
              <Dropdown label={group} active={items.some(isActive)}>
                {links(items)}
              </Dropdown>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
