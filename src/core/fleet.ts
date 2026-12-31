/** Tipos de servicio de un vehículo. */
export const SERVICE_TYPES = {
  PREVENTIVE: "Preventivo",
  CORRECTIVE: "Correctivo",
  TIRES: "Llantas",
  INSPECTION: "Verificación",
  OTHER: "Otro",
} as const;

export type ServiceType = keyof typeof SERVICE_TYPES;
