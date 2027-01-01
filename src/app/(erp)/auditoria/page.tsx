import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listAudit } from "@/modules/admin";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

const ACTIONS: Record<string, string> = { create: "Creó", update: "Modificó" };
const ENTITIES: Record<string, string> = {
  branch: "Sucursal",
  cashMove: "Efectivo de caja",
  category: "Categoría",
  paymentTerm: "Plazo de pago",
  shippingMethod: "Forma de envío",
  company: "Empresa",
  contact: "Contacto",
  customField: "Campo personalizado",
  location: "Ubicación",
  payment: "Cobro",
  priceList: "Lista de precios",
  product: "Producto",
  purchase: "Compra",
  purchaseReturn: "Devolución a proveedor",
  receipt: "Recepción",
  register: "Caja",
  role: "Rol",
  sale: "Venta",
  saleInvoice: "Comprobante de venta",
  saleReturn: "Devolución",
  shift: "Turno de caja",
  stockDocument: "Movimiento de inventario",
  stockMinimum: "Mínimos y ubicaciones",
  supplierCredit: "Nota de crédito de proveedor",
  supplierInvoice: "Factura de proveedor",
  supplierPayment: "Pago a proveedor",
  tax: "Impuesto",
  unit: "Unidad",
  user: "Usuario",
  warehouse: "Almacén",
};
const date = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "America/Mexico_City",
});

export default async function AuditPage({ searchParams }: PageProps<"/auditoria">) {
  const ctx = await pageContext("audit.read");
  const params = await listParams(searchParams);
  return (
    <Sheet fill title="Auditoría">
      <DataTable
        path="/auditoria"
        params={params}
        dates
        {...await listAudit(ctx, params)}
        columns={[
          { label: "Fecha", render: (a) => date.format(a.createdAt) },
          { label: "Usuario", render: (a) => a.user.name },
          { label: "Acción", render: (a) => ACTIONS[a.action] ?? a.action },
          { label: "Registro", render: (a) => ENTITIES[a.entity] ?? a.entity },
          {
            label: "Datos",
            wrap: true,
            render: (a) => <code className="text-xs break-all">{JSON.stringify(a.data)}</code>,
          },
        ]}
      />
    </Sheet>
  );
}
