import { redirect } from "next/navigation";
import { getSession } from "@/core/context";
import { LoginForm } from "@/modules/admin";

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return (
    <main className="min-h-screen bg-linear-to-br from-primary/10 via-base-200 to-base-200 p-4 pt-[12vh]">
      <title>Entrar · Lite ERP</title>
      <section className="surface mx-auto flex max-w-md flex-col gap-6 p-8">
        <h1 className="text-2xl font-semibold">Entrar a Lite ERP</h1>
        <LoginForm />
      </section>
    </main>
  );
}
