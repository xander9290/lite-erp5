import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { CompanyForm, HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function CompanyPage() {
  const { company, user, permissions } = await pageContext("company.write");
  return (
    <Sheet
      title="Empresa"
      tools={can(permissions, "audit.read") && <HistoryButton entity="company" id={company.id} />}
      action={user.isAdmin && { href: "/empresa/nueva", label: "Nueva empresa" }}
    >
      <CompanyForm
        key={company.id}
        company={{
          name: company.name,
          code: company.code,
          taxId: company.taxId ?? "",
          legalName: company.legalName ?? "",
          taxRegime: company.taxRegime ?? "",
          fiscalZip: company.fiscalZip ?? "",
          labelFormat: company.labelFormat ?? "",
        }}
      />
    </Sheet>
  );
}
