/** Tipos de servicio de un vehículo. */
export const SERVICE_TYPES = {
  PREVENTIVE: "Preventivo",
  CORRECTIVE: "Correctivo",
  TIRES: "Llantas",
  INSPECTION: "Verificación",
  OTHER: "Otro",
} as const;

export type ServiceType = keyof typeof SERVICE_TYPES;

/** Cuánto recorre un viaje por carretera federal, del origen al destino final. */
export const FEDERAL_ROADS = {
  NO_FEDERAL: "No",
  UP_TO_30: "Hasta 30 km",
  OVER_30: "Más de 30 km",
} as const;

export type FederalRoad = keyof typeof FEDERAL_ROADS;

/**
 * Si el viaje necesita Carta Porte; `null` si falta saber la ruta o el vehículo.
 * Reglas 2.7.7.2.1 y 2.7.7.2.8: hasta 30 km, solo se libran los vehículos de hasta 2 ejes.
 */
export function needsWaybill(road?: string | null, satConfig?: string | null) {
  if (!road) return null;
  if (road !== "UP_TO_30") return road === "OVER_30";
  return satConfig ? satConfig === "C3" : null;
}
