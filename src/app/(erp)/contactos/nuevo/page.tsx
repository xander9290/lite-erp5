import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { memberOptions } from "@/modules/admin";
import { ContactForm } from "@/modules/contacts";
import { priceListOptions } from "@/modules/price-lists";
import { Sheet } from "@/ui/sheet";

export default async function NewContactPage() {
  const ctx = await pageContext("contact.write");
  return (
    <Sheet trail={[{ href: "/contactos", label: "Contactos" }]} title="Nuevo contacto">
      <ContactForm
        salespeople={await memberOptions(ctx)}
        priceLists={await priceListOptions(ctx)}
        customFields={await getCustomFields(ctx, "CONTACT")}
        canCredit={can(ctx.permissions, "contact.credit")}
      />
    </Sheet>
  );
}
