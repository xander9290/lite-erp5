import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { memberOptions } from "@/modules/admin";
import { ContactForm, getContact } from "@/modules/contacts";
import { priceListOptions } from "@/modules/price-lists";
import { Sheet } from "@/ui/sheet";

export default async function ContactPage({ params }: PageProps<"/contactos/[id]">) {
  const ctx = await pageContext("contact.read");
  const { id } = await params;
  const contact = await getContact(ctx, id);
  if (!contact) notFound();
  return (
    <Sheet trail={[{ href: "/contactos", label: "Contactos" }]} title={contact.name}>
      <ContactForm
        id={id}
        contact={contact}
        salespeople={await memberOptions(ctx, contact.salespersonId)}
        priceLists={await priceListOptions(ctx, contact.priceListId)}
        customFields={await getCustomFields(ctx, "CONTACT")}
        canCredit={can(ctx.permissions, "contact.credit")}
        readOnly={!can(ctx.permissions, "contact.write")}
      />
    </Sheet>
  );
}
