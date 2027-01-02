import { KeyRound, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { hasRestaurant } from "@/core/restaurant";
import { BranchSwitcher, CompanySwitcher } from "@/modules/admin";
import { Dropdown } from "@/ui/dropdown";
import { SignOut } from "@/ui/sign-out";
import { ThemeToggle } from "@/ui/theme-toggle";
import { AppNav } from "./app-nav";
import { allowedApps } from "./apps";

export default async function ErpLayout({ children }: LayoutProps<"/">) {
  const { user, companies, companyId, branches, branchId, permissions } = await pageContext();
  const restaurant = await hasRestaurant(companyId);
  const words = user.name.trim().split(/\s+/);
  const initials = [words[0], ...(words.length > 1 ? [words.at(-1)!] : [])].map((w) => w[0]);
  return (
    <div className="flex h-dvh flex-col bg-base-200">
      <header className="app-bar relative z-40 flex min-h-14 shrink-0 flex-wrap items-center gap-2 px-4 py-2">
        <Link href="/" className="btn btn-ghost btn-sm font-semibold">
          Lite ERP
        </Link>
        <AppNav
          key={`${companyId} ${branchId}`}
          apps={allowedApps(permissions, restaurant).map(({ name, items }) => ({ name, items }))}
        />
        <div className="ml-auto flex items-center gap-2">
          <CompanySwitcher
            items={companies.map(({ id, name, permissions }) => ({
              id,
              name,
              sections: allowedApps(permissions, true).flatMap((a) => a.items.map((i) => i.href)),
            }))}
            current={companyId}
          />
          {branches.length > 1 && (
            <BranchSwitcher
              items={branches.map(({ id, name }) => ({ id, name }))}
              current={branchId}
            />
          )}
          <ThemeToggle />
          <Dropdown
            end
            accessibleLabel={`Menú de ${user.name}`}
            label={
              <>
                <span
                  aria-hidden="true"
                  className="flex size-7 items-center justify-center rounded-full bg-white/20 text-xs font-semibold uppercase"
                >
                  {initials}
                </span>
                <span className="max-w-36 truncate max-md:hidden">{user.name}</span>
              </>
            }
          >
            <p className="mb-1 border-b border-base-300 px-3 py-2 text-sm">
              <span className="block truncate font-semibold">{user.name}</span>
              <span className="block truncate text-xs opacity-60">{user.email}</span>
            </p>
            <div className="flex flex-col [&_.btn]:justify-start">
              <Link href="/cuenta" className="btn btn-ghost btn-sm">
                <KeyRound size={16} aria-hidden="true" />
                Cambiar contraseña
              </Link>
              {can(permissions, "pos.supervise") && (
                <Link href="/cuenta/clave" className="btn btn-ghost btn-sm">
                  <ShieldCheck size={16} aria-hidden="true" />
                  Clave de supervisor
                </Link>
              )}
              <SignOut />
            </div>
          </Dropdown>
        </div>
      </header>
      {/* Al cambiar de empresa o sucursal, los formularios empiezan de nuevo. */}
      <main
        key={`${companyId} ${branchId}`}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
      >
        {children}
      </main>
    </div>
  );
}
