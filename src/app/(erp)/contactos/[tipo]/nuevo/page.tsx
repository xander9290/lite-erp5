import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { memberOptions } from "@/modules/admin";
import { CONTACT_LISTS, ContactForm, isContactList, paymentTermOptions } from "@/modules/contacts";
import { priceListOptions } from "@/modules/price-lists";
import { Sheet } from "@/ui/sheet";

export default async function NewContactPage({ params }: PageProps<"/contactos/[tipo]/nuevo">) {
  const { tipo } = await params;
  if (!isContactList(tipo)) notFound();
  const { title, create } = CONTACT_LISTS[tipo];
  const ctx = await pageContext("contact.write");
  return (
    <Sheet trail={[{ href: `/contactos/${tipo}`, label: title }]} title={create}>
      <ContactForm
        list={tipo}
        salespeople={await memberOptions(ctx)}
        priceLists={await priceListOptions(ctx)}
        paymentTerms={await paymentTermOptions(ctx)}
        customFields={await getCustomFields(ctx, "CONTACT")}
        canCredit={can(ctx.permissions, "contact.credit")}
      />
    </Sheet>
  );
}
