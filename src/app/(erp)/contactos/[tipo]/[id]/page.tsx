import { notFound, redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { memberOptions, HistoryButton } from "@/modules/admin";
import {
  CONTACT_LISTS,
  ContactForm,
  getContact,
  isContactList,
  paymentTermOptions,
} from "@/modules/contacts";
import { countInvoices } from "@/modules/invoicing";
import { priceListOptions } from "@/modules/price-lists";
import { countPurchases } from "@/modules/purchases";
import { countSales } from "@/modules/sales";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function ContactPage({ params }: PageProps<"/contactos/[tipo]/[id]">) {
  const ctx = await pageContext("contact.read");
  const { tipo, id } = await params;
  if (!isContactList(tipo)) notFound();
  const contact = await getContact(ctx, id);
  if (!contact) notFound();
  // Dejó de ser cliente o proveedor: ahora está en la otra lista.
  if (!contact[CONTACT_LISTS[tipo].role])
    redirect(`/contactos/${tipo === "clientes" ? "proveedores" : "clientes"}/${id}`);
  const related = (
    <Related
      items={[
        contact.isCustomer &&
          can(ctx.permissions, "sale.read") && {
            href: `/ventas?cliente=${id}`,
            label: "Ventas",
            count: await countSales(ctx, { customerId: id }),
          },
        contact.isSupplier &&
          can(ctx.permissions, "purchase.read") && {
            href: `/compras?proveedor=${id}`,
            label: "Compras",
            count: await countPurchases(ctx, { supplierId: id }),
          },
        contact.isSupplier &&
          can(ctx.permissions, "supplierInvoice.read") && {
            href: `/facturas-proveedor?proveedor=${id}`,
            label: "Facturas",
            count: await countInvoices(ctx, { supplierId: id }),
          },
      ]}
    />
  );
  return (
    <Sheet
      create={can(ctx.permissions, "contact.write") && `/contactos/${tipo}/nuevo`}
      trail={[{ href: `/contactos/${tipo}`, label: CONTACT_LISTS[tipo].title }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="contact" id={id} />}
      title={contact.name}
      status={related}
    >
      <ContactForm
        list={tipo}
        id={id}
        contact={contact}
        salespeople={await memberOptions(ctx, contact.salespersonId)}
        priceLists={await priceListOptions(ctx, contact.priceListId)}
        paymentTerms={await paymentTermOptions(ctx, [
          contact.paymentTermId,
          contact.supplierTermId,
        ])}
        customFields={await getCustomFields(ctx, "CONTACT")}
        canCredit={can(ctx.permissions, "contact.credit")}
        readOnly={!can(ctx.permissions, "contact.write")}
      />
    </Sheet>
  );
}
