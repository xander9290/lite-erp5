import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { listParams } from "@/core/list";
import { CollectForm, customerDebt, pendingCustomers } from "@/modules/sales";
import { Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

const trail = [{ href: "/cobros", label: "Cobros" }];

export default async function NewCollectionPage({ searchParams }: PageProps<"/cobros/nuevo">) {
  const ctx = await pageContext("sale.collect");
  const { filters } = await listParams(searchParams, ["cliente"]);

  if (!filters.cliente) {
    const customers = await pendingCustomers(ctx);
    return (
      <Sheet trail={trail} title="¿A quién le cobras?">
        {customers.length ? (
          <Rows
            rows={customers}
            columns={[
              {
                label: "Cliente",
                render: (c) => (
                  <Link
                    href={`/cobros/nuevo?cliente=${c.id}`}
                    className="link font-medium link-primary"
                  >
                    {c.name}
                  </Link>
                ),
              },
              { label: "Ventas pendientes", render: (c) => c.sales, numeric: true },
              { label: "Saldo", render: (c) => c.balance, numeric: true },
            ]}
          />
        ) : (
          <p className="p-4 text-sm">No hay ventas por cobrar.</p>
        )}
      </Sheet>
    );
  }

  const customer = await customerDebt(ctx, filters.cliente);
  if (!customer) notFound();
  return (
    <Sheet trail={trail} title={`Cobro a ${customer.name}`}>
      {customer.more && (
        <p className="m-3 alert alert-info">
          Debe más ventas: aquí están las {customer.sales.length} que vencen antes.
        </p>
      )}
      {customer.sales.length ? (
        <CollectForm customerId={customer.id} sales={customer.sales} today={today()} />
      ) : (
        <p className="p-4 text-sm">Este cliente no debe ninguna venta.</p>
      )}
    </Sheet>
  );
}
