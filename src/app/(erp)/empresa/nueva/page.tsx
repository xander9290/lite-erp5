import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { CompanyForm } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function NewCompanyPage() {
  if (!(await pageContext()).user.isAdmin) notFound();
  return (
    <Sheet trail={[{ href: "/empresa", label: "Empresa" }]} title="Nueva empresa">
      <CompanyForm />
    </Sheet>
  );
}
