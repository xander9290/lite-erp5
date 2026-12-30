import { pageContext } from "@/core/context";
import { CompanyForm } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function CompanyPage() {
  const { company, user } = await pageContext("company.write");
  return (
    <Sheet title="Empresa"
      action={user.isAdmin && { href: "/empresa/nueva", label: "Nueva empresa" }}
    >
      <CompanyForm key={company.id} company={{ name: company.name, code: company.code, taxId: company.taxId ?? "" }} />
    </Sheet>
  );
}
