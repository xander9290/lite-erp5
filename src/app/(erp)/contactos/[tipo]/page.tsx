import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { formatPhone } from "@/core/phone";
import { CONTACT_LISTS, isContactList, listContacts } from "@/modules/contacts";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function ContactsPage(props: PageProps<"/contactos/[tipo]">) {
  const { tipo } = await props.params;
  if (!isContactList(tipo)) notFound();
  const { title, create } = CONTACT_LISTS[tipo];
  const path = `/contactos/${tipo}`;
  const ctx = await pageContext("contact.read");
  const params = await listParams(props.searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title={title}
      action={
        can(ctx.permissions, "contact.write") && {
          href: `${path}/nuevo`,
          label: create,
        }
      }
    >
      <DataTable
        path={path}
        params={params}
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activos" },
              { value: "archivados", label: "Archivados" },
            ],
          },
        ]}
        {...await listContacts(ctx, { ...params, filters: { ...params.filters, tipo } })}
        columns={[
          { label: "Nombre", sort: "nombre", render: (c) => c.name },
          { label: "RFC", sort: "rfc", render: (c) => c.taxId },
          {
            label: "Tipo",
            render: (c) =>
              [c.isCustomer && "Cliente", c.isSupplier && "Proveedor"].filter(Boolean).join(" y "),
          },
          { label: "Teléfono", render: (c) => formatPhone(c.phone ?? "") },
          { label: "Correo", sort: "correo", render: (c) => c.email },
        ]}
        rowHref={(c) => `${path}/${c.id}`}
      />
    </Sheet>
  );
}
