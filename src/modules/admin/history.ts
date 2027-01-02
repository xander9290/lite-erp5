import { showDate } from "@/core/dates";
import { DEVICE_TYPES } from "@/core/devices";
import { FEDERAL_ROADS, SERVICE_TYPES } from "@/core/fleet";
import { BUTTON_COLORS, REGISTER_MODES } from "@/core/menu";
import { formatPhone } from "@/core/phone";
import { SHIPPING_TYPES, STAGES, TRIP_STATUSES } from "@/core/shipping";

type Data = Record<string, unknown>;
export type HistoryEntry = { action: string; data: unknown };
export type Change = { label: string; from?: string; to?: string };

/** Los que no están aquí, como folios y datos internos, no se muestran. */
const LABELS: Record<string, string> = {
  active: "Activo",
  address: "Dirección",
  allBranches: "Todas las sucursales",
  allowsDecimals: "Admite decimales",
  addresses: "Direcciones",
  amount: "Importe",
  areaId: "Área",
  areas: "Comandas de",
  attendedById: "Atendió",
  barcode: "Código de barras",
  branchId: "Sucursal",
  branchIds: "Sucursales",
  brand: "Marca",
  buyerId: "Comprador",
  cancelled: "Anulado",
  categoryId: "Categoría",
  cancelNote: "Explicación",
  cancelReason: "Motivo del SAT",
  cfdiUse: "Uso de CFDI",
  code: "Código",
  color: "Color",
  cost: "Costo",
  countedCash: "Efectivo contado",
  creditDays: "Días de crédito",
  creditLimit: "Límite de crédito",
  customerId: "Cliente",
  date: "Fecha",
  dateFrom: "Desde",
  dateTo: "Hasta",
  days: "Días",
  deliverTo: "Entregar en",
  deliveryNotes: "Notas de la entrega",
  description: "Descripción",
  difference: "Diferencia",
  differenceReason: "Motivo de la diferencia",
  discount: "Descuento general",
  departTime: "Hora de salida",
  departOdometer: "Kilometraje de salida",
  driverId: "Chofer",
  courier: "Repartidor",
  email: "Correo",
  evidence: "Evidencia",
  federalRoad: "Carretera federal",
  failed: "No entregado",
  fiscalZip: "Código postal fiscal",
  hasButton: "Botón en la caja",
  grossTons: "Peso bruto",
  insurer: "Aseguradora",
  ingredients: "Receta",
  recipeYield: "Una tanda rinde",
  isCustomer: "Es cliente",
  itemsCancelled: "Cancelado en cocina",
  joined: "Se le juntó",
  joinedTo: "Se juntó con",
  split: "Pasó a otra cuenta",
  splitFrom: "Separada de",
  tip: "Propina",
  tipCancelled: "Propina anulada",
  isDefault: "Agregar a los productos nuevos",
  isPurchased: "Se compra",
  isSold: "Se vende",
  isSupplier: "Es proveedor",
  kind: "Tipo",
  label: "Nombre",
  legalName: "Razón social",
  licenseExpiresAt: "Vence la licencia",
  licenseNumber: "Número de licencia",
  licenseType: "Tipo de licencia",
  lines: "Líneas",
  locations: "Ubicaciones",
  maxLoadKg: "Capacidad de carga",
  maximum: "Máximo",
  membershipId: "Usuario",
  minimum: "Mínimo",
  mode: "Modo",
  model: "Modelo",
  modifierGroupIds: "Modificadores",
  modifiers: "Opciones",
  name: "Nombre",
  nextDate: "Próximo servicio",
  nextOdometer: "Próximo kilometraje",
  notes: "Notas",
  odometer: "Kilometraje",
  openingCash: "Fondo inicial",
  options: "Opciones",
  parentId: "Dentro de",
  paymentForm: "Forma de pago",
  paymentTermId: "Plazo de pago",
  people: "Personas de contacto",
  permissions: "Permisos",
  permitNumber: "Número de permiso",
  permitType: "Permiso SICT",
  phone: "Teléfono",
  pickSteps: "Etapas de surtido",
  usesLocations: "Usar ubicaciones",
  plates: "Placas",
  policyExpiresAt: "Vence la póliza",
  policyNumber: "Número de póliza",
  position: "Posición",
  price: "Precio",
  priceListId: "Lista de precios",
  rate: "Tasa",
  receiptIds: "Recepciones",
  receivedBy: "Recibió",
  registerId: "Caja",
  reference: "Referencia",
  reason: "Motivo",
  required: "Obligatorio",
  returnOdometer: "Kilometraje de regreso",
  roleId: "Rol",
  salespersonId: "Vendedor",
  satCode: "Clave SAT",
  satConfig: "Configuración del SAT",
  satTax: "Impuesto del SAT",
  shippingMethodId: "Distribución",
  sku: "SKU",
  stage: "Entrega",
  maybeHazardous: "Clave que puede ser peligrosa",
  withoutWaybill: "Salió sin Carta Porte",
  soldOut: "Agotado",
  specialCargo: "Material peligroso o medicamento",
  state: "Estado",
  stops: "Entregas",
  supplierTermId: "Plazo del proveedor",
  supplierId: "Proveedor",
  symbol: "Símbolo",
  tableId: "Mesa",
  service: "Cambió a",
  taxId: "RFC",
  taxRegime: "Régimen fiscal",
  taxIds: "Impuestos",
  toWarehouseId: "Entra a",
  total: "Total",
  tracking: "Seguimiento",
  tripStatus: "Estado",
  type: "Tipo",
  unitId: "Unidad",
  uuid: "Folio fiscal",
  units: "Otras unidades",
  vehicleId: "Vehículo",
  warehouseId: "Almacén",
  weightKg: "Peso en kg",
  year: "Año",
  zip: "Código postal",
  zone: "Zona",
  baud: "Velocidad",
  bridgeId: "Puente",
  columns: "Letras por renglón",
  command: "Orden para pesar",
  drawerOpened: "Abrió el cajón",
  supervisorKey: "Clave de supervisor",
  hasDrawer: "Cajón de dinero",
  keyRenewed: "Clave nueva",
  labelFormat: "Código de etiquetas",
  printerId: "Impresora de tickets",
  scaleId: "Báscula",
  prepared: "Se prepara",
  printsBills: "Cuentas de las mesas",
};
const VALUES: Record<string, string> = {
  ...DEVICE_TYPES,
  GOOD: "Bien",
  SERVICE: "Servicio",
  NONE: "Ninguno",
  LOT: "Por lote y caducidad",
  SERIAL: "Por número de serie",
  TRANSFER: "Traslado",
  WITHHOLDING: "Retención",
  IVA_EXEMPT: "IVA exento",
  ...BUTTON_COLORS,
  ...REGISTER_MODES,
  ...SERVICE_TYPES,
  ...FEDERAL_ROADS,
  ...STAGES,
  ...TRIP_STATUSES,
  ...Object.fromEntries(Object.entries(SHIPPING_TYPES).map(([type, { label }]) => [type, label])),
};

const isObject = (v: unknown): v is Data => !!v && typeof v === "object" && !Array.isArray(v);
/** "10" y "10.00" son iguales; "0123" es un texto, como un teléfono. */
const isNumber = (v: unknown) => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(String(v));
const isEmpty = (v: unknown) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
/** PostgreSQL no conserva el orden de las propiedades de un JSON. */
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable)}]`
    : isObject(v)
      ? `{${Object.keys(v)
          .sort()
          .filter((k) => k !== "id")
          .map((k) => `${k}:${stable(v[k])}`)}}`
      : isEmpty(v)
        ? ""
        : isNumber(v)
          ? String(Number(v))
          : JSON.stringify(v);
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** Lo que cambió en cada registro de auditoría de un mismo documento, del primero al último. */
export function history(entries: HistoryEntry[], names: Record<string, string> = {}) {
  let known: Data = {};
  const show = (v: unknown) => {
    if (typeof v === "boolean") return v ? "Sí" : "No";
    if (isEmpty(v)) return "vacío";
    const text = String(v);
    if (/^\+\d{8,15}$/.test(text)) return formatPhone(text);
    return names[text] ?? VALUES[text] ?? showDate(text);
  };
  return entries.map(({ action, data: raw }) => {
    const data = isObject(raw) ? raw : {};
    const { status, closed, received, accepted, tiers, previous, percent } = data;
    const changes: Change[] = [];
    if (Array.isArray(accepted))
      changes.push({ label: "Avisos aceptados", to: accepted.map(String).join(" ") });
    // Precios fijos de una lista: no son datos de la lista, sino de uno de sus productos.
    if (tiers !== undefined || percent !== undefined) {
      const prices = (v: unknown) =>
        Array.isArray(v) && v.length
          ? v.map((t: Data) => `$${t.price} desde ${t.minQuantity}`).join(", ")
          : "sin precio fijo";
      changes.push(
        percent === undefined
          ? {
              label: `Precio de ${show(data.productId)}`,
              from: prices(previous),
              to: prices(tiers),
            }
          : { label: "Precios fijos", to: `${percent} %` },
      );
      return { did: "Modificó", changes };
    }
    const { custom, ...fields } = data;
    const next: Data = { ...fields };
    if (isObject(custom))
      for (const [id, value] of Object.entries(custom)) next[`custom.${id}`] = value;
    // Sin una foto anterior no se sabe qué cambió.
    if (action !== "create" && Object.keys(known).length)
      for (const [key, value] of Object.entries(next)) {
        const label = key.startsWith("custom.") ? names[key.slice(7)] : LABELS[key];
        if (!label || same(known[key], value)) continue;
        changes.push(
          isObject(value) || Array.isArray(value) || Array.isArray(known[key])
            ? { label }
            : { label, ...(key in known && { from: show(known[key]) }), to: show(value) },
        );
      }
    known = { ...known, ...next };
    const did =
      action === "create"
        ? "Creó"
        : received
          ? "Recibió"
          : status === "SENT"
            ? "Envió"
            : status === "CONFIRMED"
              ? "Confirmó"
              : status === "CANCELLED"
                ? "Canceló"
                : closed === undefined
                  ? "Modificó"
                  : closed
                    ? "Cerró"
                    : "Reabrió";
    return { did, changes };
  });
}
