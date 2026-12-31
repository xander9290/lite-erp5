import { redirect } from "next/navigation";
import { getContext, getSession } from "@/core/context";
import { SignOut } from "@/ui/sign-out";

export default async function NoAccessPage() {
  if (!(await getSession())) redirect("/login");
  if (await getContext()) redirect("/");
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-start justify-center gap-4 p-6">
      <title>Sin acceso · Lite ERP</title>
      <h1 className="text-2xl font-semibold">Sin acceso</h1>
      <p>Tu cuenta no tiene acceso a ninguna empresa. Pídelo a tu administrador.</p>
      <SignOut />
    </main>
  );
}
