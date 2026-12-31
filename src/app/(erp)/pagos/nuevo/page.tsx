import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { listParams } from "@/core/list";
import { getSupplier, payableInvoices, PaymentForm, pendingSuppliers } from "@/modules/invoicing";
import { Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

const payments = { href: "/pagos", label: "Pagos" };

export default async function NewPaymentPage({ searchParams }: PageProps<"/pagos/nuevo">) {
  const ctx = await pageContext("supplierInvoice.pay");
  const { filters } = await listParams(searchParams, ["proveedor", "factura"]);

  if (!filters.proveedor) {
    const suppliers = await pendingSuppliers(ctx);
    return (
      <Sheet trail={[payments]} title="¿A quién le pagas?">
        {suppliers.length ? (
          <Rows
            rows={suppliers}
            columns={[
              {
                label: "Proveedor",
                render: (s) => (
                  <Link
                    href={`/pagos/nuevo?proveedor=${s.id}`}
                    className="link font-medium link-primary"
                  >
                    {s.name}
                  </Link>
                ),
              },
              { label: "Facturas pendientes", render: (s) => s.invoices, numeric: true },
              { label: "Saldo", render: (s) => s.balance, numeric: true },
            ]}
          />
        ) : (
          <p className="p-4 text-sm">No hay facturas por pagar.</p>
        )}
      </Sheet>
    );
  }

  const [supplier, invoices] = await Promise.all([
    getSupplier(ctx, filters.proveedor),
    payableInvoices(ctx, filters.proveedor),
  ]);
  if (!supplier) notFound();
  return (
    <Sheet trail={[payments]} title={`Pago a ${supplier.name}`}>
      {invoices.length ? (
        <PaymentForm
          supplierId={supplier.id}
          invoices={invoices}
          invoiceId={filters.factura}
          today={today()}
        />
      ) : (
        <p className="p-4 text-sm">Este proveedor no tiene facturas por pagar.</p>
      )}
    </Sheet>
  );
}
