import Link from "next/link";
import { pageContext } from "@/core/context";
import { hasRestaurant } from "@/core/restaurant";
import { allowedApps } from "./apps";

export default async function HomePage() {
  const { permissions, companyId } = await pageContext();
  const restaurant = await hasRestaurant(companyId);
  return (
    <>
      <title>Lite ERP</title>
      <h1 className="sr-only">Aplicaciones</h1>
      <ul className="mx-auto grid w-full max-w-5xl grid-cols-[repeat(auto-fit,8rem)] justify-center gap-6 p-4">
        {allowedApps(permissions, restaurant).map(({ name, icon: Icon, items }) => (
          <li key={name} className="app-tile">
            <Link
              href={items[0].href}
              className="group flex flex-col items-center gap-3 px-2 py-3 text-center text-[0.8125rem] font-semibold"
            >
              <span className="app-tile-icon flex size-16 items-center justify-center rounded-2xl transition group-hover:-translate-y-0.5 group-active:scale-95 motion-reduce:transform-none">
                <Icon size={26} strokeWidth={1.8} aria-hidden="true" />
              </span>
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
