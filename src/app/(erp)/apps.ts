import {
  Package,
  PackageCheck,
  Receipt,
  ShoppingCart,
  Store,
  Truck,
  Settings,
  Users,
  Van,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { can, type Permission } from "@/core/permissions";

export type MenuItem = {
  href: string;
  label: string;
  /** Los que comparten grupo van juntos en un menú desplegable. */
  group?: string;
};

export type App = { name: string; items: MenuItem[] };

const APPS: {
  name: string;
  icon: LucideIcon;
  items: (MenuItem & { permission: Permission; restaurant?: boolean })[];
}[] = [
  {
    name: "Ventas",
    icon: ShoppingCart,
    items: [
      { href: "/ventas", label: "Ventas", permission: "sale.read" },
      {
        href: "/catalogos/envios",
        label: "Formas de envío",
        group: "Configuración",
        permission: "catalog.read",
      },
    ],
  },
  {
    name: "Punto de venta",
    icon: Store,
    items: [
      { href: "/caja", label: "Vender", permission: "pos.use" },
      { href: "/cuentas", label: "Cuentas", permission: "pos.order", restaurant: true },
      { href: "/domicilios", label: "Domicilios", permission: "pos.order", restaurant: true },
      { href: "/cocina", label: "Cocina", permission: "kitchen.use", restaurant: true },
      { href: "/turnos", label: "Turnos", permission: "pos.use" },
      { href: "/monitor", label: "Monitor", permission: "pos.monitor" },
      {
        href: "/cajas",
        label: "Cajas",
        group: "Configuración",
        permission: "pos.supervise",
      },
      {
        href: "/equipos",
        label: "Impresoras y básculas",
        group: "Configuración",
        permission: "pos.supervise",
      },
      {
        href: "/impresiones",
        label: "Sin imprimir",
        group: "Configuración",
        permission: "pos.order",
      },
      {
        href: "/puentes",
        label: "Puentes",
        group: "Configuración",
        permission: "pos.supervise",
      },
      {
        href: "/catalogos/areas",
        label: "Áreas de preparación",
        group: "Configuración",
        permission: "catalog.read",
        restaurant: true,
      },
      {
        href: "/mesas",
        label: "Mesas",
        group: "Configuración",
        permission: "pos.supervise",
        restaurant: true,
      },
    ],
  },
  {
    name: "Compras",
    icon: Truck,
    items: [{ href: "/compras", label: "Compras", permission: "purchase.read" }],
  },
  {
    name: "Facturación",
    icon: Receipt,
    items: [
      {
        href: "/facturas",
        label: "Facturas de venta",
        group: "Clientes",
        permission: "saleInvoice.read",
      },
      {
        href: "/por-cobrar",
        label: "Por cobrar",
        group: "Clientes",
        permission: "saleInvoice.read",
      },
      { href: "/cobros", label: "Cobros", group: "Clientes", permission: "saleInvoice.read" },
      {
        href: "/facturas/global",
        label: "Factura global",
        group: "Clientes",
        permission: "sale.stamp",
      },
      {
        href: "/facturas-proveedor",
        label: "Facturas de proveedor",
        group: "Proveedores",
        permission: "supplierInvoice.read",
      },
      {
        href: "/por-pagar",
        label: "Por pagar",
        group: "Proveedores",
        permission: "supplierInvoice.read",
      },
      {
        href: "/pagos",
        label: "Pagos",
        group: "Proveedores",
        permission: "supplierInvoice.read",
      },
      {
        href: "/sin-factura",
        label: "Recibido sin factura",
        group: "Proveedores",
        permission: "supplierInvoice.read",
      },
    ],
  },
  {
    name: "Contactos",
    icon: Users,
    items: [
      {
        href: "/contactos/clientes",
        label: "Clientes",
        group: "Catálogos",
        permission: "contact.read",
      },
      {
        href: "/contactos/proveedores",
        label: "Proveedores",
        group: "Catálogos",
        permission: "contact.read",
      },
      {
        href: "/catalogos/plazos",
        label: "Plazos de pago",
        group: "Configuración",
        permission: "catalog.read",
      },
    ],
  },
  {
    name: "Productos",
    icon: Package,
    items: [
      { href: "/productos", label: "Productos", permission: "product.read" },
      { href: "/listas", label: "Listas de precios", permission: "priceList.read" },
      {
        href: "/catalogos/unidades",
        label: "Unidades",
        group: "Configuración",
        permission: "catalog.read",
      },
      {
        href: "/catalogos/categorias",
        label: "Categorías",
        group: "Configuración",
        permission: "catalog.read",
      },
      {
        href: "/catalogos/modificadores",
        label: "Modificadores",
        group: "Configuración",
        permission: "catalog.read",
        restaurant: true,
      },
      {
        href: "/catalogos/impuestos",
        label: "Impuestos",
        group: "Configuración",
        permission: "catalog.read",
      },
    ],
  },
  {
    name: "Inventario",
    icon: Warehouse,
    items: [
      { href: "/existencias", label: "Existencias", permission: "stock.read" },
      { href: "/movimientos", label: "Movimientos", permission: "stock.read" },
      { href: "/almacenes", label: "Almacenes", permission: "warehouse.read" },
      {
        href: "/ubicaciones",
        label: "Ubicaciones",
        group: "Configuración",
        permission: "warehouse.read",
      },
    ],
  },
  {
    name: "Distribución",
    icon: PackageCheck,
    items: [
      { href: "/pedidos", label: "Pedidos", permission: "delivery.read" },
      { href: "/viajes", label: "Viajes", permission: "delivery.read" },
      { href: "/bitacora", label: "Bitácora", permission: "delivery.read" },
      { href: "/mis-viajes", label: "Mis viajes", permission: "delivery.drive" },
    ],
  },
  {
    name: "Flota",
    icon: Van,
    items: [
      { href: "/vehiculos", label: "Vehículos", permission: "fleet.read" },
      { href: "/choferes", label: "Choferes", permission: "fleet.read" },
      { href: "/servicios", label: "Servicios", permission: "fleet.read" },
    ],
  },
  {
    name: "Ajustes",
    icon: Settings,
    items: [
      { href: "/empresa", label: "Empresa", permission: "company.write" },
      { href: "/sucursales", label: "Sucursales", permission: "company.write" },
      { href: "/usuarios", label: "Usuarios", permission: "user.read" },
      { href: "/roles", label: "Roles", permission: "role.read" },
      { href: "/campos", label: "Campos personalizados", permission: "customField.write" },
      { href: "/auditoria", label: "Auditoría", permission: "audit.read" },
    ],
  },
];

/** Aplicaciones con al menos una pantalla permitida. `restaurant`: la empresa tiene una caja así. */
export const allowedApps = (permissions: string[], restaurant: boolean) =>
  APPS.map((app) => ({
    ...app,
    items: app.items.filter((i) => (restaurant || !i.restaurant) && can(permissions, i.permission)),
  })).filter((app) => app.items.length > 0);
