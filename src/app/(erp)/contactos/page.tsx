import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listContacts } from "@/modules/contacts";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function ContactsPage({ searchParams }: PageProps<"/contactos">) {
  const ctx = await pageContext("contact.read");
  const params = await listParams(searchParams, ["tipo", "estado"]);
  return (
    <Sheet fill
        title="Contactos"
        action={
          can(ctx.permissions, "contact.write") && {
            href: "/contactos/nuevo",
            label: "Nuevo contacto",
          }
        }>
      <DataTable
        path="/contactos"
        params={params}
        filters={[
          {
            name: "tipo",
            label: "Tipo",
            options: [
              { value: "", label: "Clientes y proveedores" },
              { value: "clientes", label: "Clientes" },
              { value: "proveedores", label: "Proveedores" },
            ],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activos" },
              { value: "archivados", label: "Archivados" },
            ],
          },
        ]}
        {...await listContacts(ctx, params)}
        columns={[
          { label: "Nombre", render: (c) => c.name },
          { label: "RFC", render: (c) => c.taxId },
          {
            label: "Tipo",
            render: (c) =>
              [c.isCustomer && "Cliente", c.isSupplier && "Proveedor"].filter(Boolean).join(" y "),
          },
          { label: "Teléfono", render: (c) => c.phone },
          { label: "Correo", render: (c) => c.email },
        ]}
        rowHref={(c) => `/contactos/${c.id}`}
      />
    </Sheet>
  );
}
