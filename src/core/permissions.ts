export const ACTIONS = { read: "Ver", write: "Editar", confirm: "Confirmar" } as const;

/** Cada módulo declara solo las acciones que le corresponden. */
export const MODULES = [
  { key: "contact", label: "Contactos", actions: ["read", "write"] },
  { key: "product", label: "Productos", actions: ["read", "write"] },
  { key: "priceList", label: "Listas de precios", actions: ["read"] },
  { key: "sale", label: "Ventas", actions: ["read", "write", "confirm"] },
  { key: "purchase", label: "Compras", actions: ["read", "write", "confirm"] },
  {
    key: "supplierInvoice",
    label: "Facturas de proveedor",
    actions: ["read", "write", "confirm"],
  },
  { key: "stock", label: "Inventario", actions: ["read", "write", "confirm"] },
  { key: "warehouse", label: "Almacenes", actions: ["read", "write"] },
  { key: "delivery", label: "Distribución", actions: ["read", "write"] },
  { key: "fleet", label: "Flota", actions: ["read", "write"] },
  {
    key: "catalog",
    label: "Unidades, categorías, impuestos, plazos y envíos",
    actions: ["read", "write"],
  },
  { key: "customField", label: "Campos personalizados", actions: ["write"] },
  { key: "company", label: "Empresa", actions: ["write"] },
  { key: "user", label: "Usuarios", actions: ["read", "write"] },
  { key: "role", label: "Roles", actions: ["read", "write"] },
  { key: "audit", label: "Auditoría", actions: ["read"] },
] as const;

/** Decisiones delicadas, con los permisos que necesitan para servir de algo. */
export const SPECIAL = {
  "contact.credit": {
    label: "Cambiar el crédito y la lista de precios de un cliente",
    needs: ["contact.write"],
  },
  "product.price": {
    label: "Cambiar precios y listas de precios",
    needs: ["product.write", "priceList.read"],
  },
  "stock.cost": { label: "Ver y capturar costos", needs: ["stock.read"] },
  "purchase.receive": {
    label: "Recibir y devolver mercancía de compras",
    needs: ["purchase.read"],
  },
  "supplierInvoice.pay": {
    label: "Pagar a proveedores y anular pagos",
    needs: ["supplierInvoice.read"],
  },
  "sale.price": { label: "Escribir precios libres y descuentos en ventas", needs: ["sale.write"] },
  "sale.belowCost": { label: "Autorizar ventas por debajo del costo", needs: ["sale.confirm"] },
  "sale.credit": { label: "Autorizar ventas sobre el límite de crédito", needs: ["sale.confirm"] },
  "saleInvoice.read": {
    label: "Ver facturación de clientes: facturas, por cobrar y cobros de toda la empresa",
    needs: ["sale.read"],
  },
  "sale.collect": {
    label: "Registrar y anular cobros",
    needs: ["sale.read", "saleInvoice.read"],
  },
  "sale.stamp": {
    label: "Timbrar facturas de venta",
    needs: ["sale.read", "saleInvoice.read"],
  },
  "sale.cancelInvoice": {
    label: "Cancelar facturas de venta ante el SAT",
    needs: ["sale.read", "saleInvoice.read"],
  },
  "delivery.drive": { label: "Ver sus viajes como chofer y registrar sus entregas", needs: [] },
  "waybill.stamp": {
    label: "Timbrar, sustituir y cancelar Cartas Porte",
    needs: ["delivery.read"],
  },
  "pos.order": {
    label: "Tomar pedidos: abrir cuentas de restaurante, cambiarlas de mesa y enviar a la cocina",
    needs: [],
  },
  "kitchen.use": {
    label: "Pantalla de cocina: ver las comandas de su sucursal y marcarlas listas",
    needs: [],
  },
  "pos.use": {
    label: "Usar la caja: vender, cobrar, facturar sus ventas y cerrar su propio turno",
    needs: ["pos.order"],
  },
  "pos.supervise": {
    label:
      "Supervisar cajas: crearlas, ver y cerrar turnos ajenos, registrar retiros, devoluciones y anulaciones",
    needs: ["pos.use", "pos.order"],
  },
  "pos.monitor": {
    label: "Monitor de ventas: ver lo vendido por día o turno, con su clave de supervisor",
    needs: ["pos.supervise", "pos.use", "pos.order"],
  },
  "sale.margin": { label: "Ver costos y márgenes en ventas", needs: ["sale.read"] },
} as const;

type ModulePermission<M> = M extends {
  key: infer K extends string;
  actions: readonly (infer A extends string)[];
}
  ? `${K}.${A}`
  : never;

export type Permission = ModulePermission<(typeof MODULES)[number]> | keyof typeof SPECIAL;

export const permissionKeys = [
  ...MODULES.flatMap((m) => m.actions.map((a) => `${m.key}.${a}`)),
  ...Object.keys(SPECIAL),
] as Permission[];

/** Agrega lo que cada permiso necesita: un especial su "Editar", y "Editar" y "Confirmar" su "Ver". */
export function withImplied(permissions: Permission[]) {
  const all = new Set<string>(permissions);
  for (const p of permissions)
    if (p in SPECIAL) SPECIAL[p as keyof typeof SPECIAL].needs.forEach((n) => all.add(n));
  for (const p of [...all]) all.add(p.replace(/\.(write|confirm)$/, ".read"));
  return permissionKeys.filter((p) => all.has(p));
}

/** ¿`granted` cubre `needed`? "*" cubre todo, y solo "*" cubre "*". */
export function can(granted: string[], ...needed: string[]) {
  return granted.includes("*") || needed.every((p) => granted.includes(p));
}
