import { Decimal } from "@/core/money";
import { clean, header, parties, relate, type Cfdi, type Company } from "./cfdi";

/** Complemento Carta Porte 3.1 para autotransporte propio, dentro de México. */
type Location = {
  TipoUbicacion: "Origen" | "Destino";
  IDUbicacion: string;
  RFCRemitenteDestinatario: string;
  NombreRemitenteDestinatario: string;
  FechaHoraSalidaLlegada: string;
  DistanciaRecorrida?: string;
  Domicilio: {
    Calle?: string;
    Referencia?: string;
    Estado: string;
    Pais: "MEX";
    CodigoPostal: string;
  };
};
export type Waybill = {
  Version: "3.1";
  IdCCP: string;
  TranspInternac: "No";
  TotalDistRec: string;
  Ubicaciones: Location[];
  Mercancias: {
    PesoBrutoTotal: string;
    UnidadPeso: "KGM";
    NumTotalMercancias: string;
    /** Lo no entregado puede regresar con la misma Carta Porte. */
    LogisticaInversaRecoleccionDevolucion: "Sí";
    Mercancia: {
      BienesTransp: string;
      Descripcion: string;
      Cantidad: string;
      ClaveUnidad: string;
      Unidad?: string;
      MaterialPeligroso?: "No";
      PesoEnKg: string;
      CantidadTransporta: { Cantidad: string; IDOrigen: string; IDDestino: string }[];
    }[];
    Autotransporte: {
      PermSCT: string;
      NumPermisoSCT: string;
      IdentificacionVehicular: {
        ConfigVehicular: string;
        PesoBrutoVehicular: string;
        PlacaVM: string;
        AnioModeloVM: string;
      };
      Seguros: { AseguraRespCivil: string; PolizaRespCivil: string };
    };
  };
  FiguraTransporte: {
    TipoFigura: "01";
    RFCFigura: string;
    NumLicencia: string;
    NombreFigura: string;
  }[];
};

export const waybillOf = (cfdi: Cfdi) => cfdi.Complemento?.Any[0]["cartaporte31:CartaPorte"];

type Place = {
  /** Vacío usa el genérico. */
  taxId: string | null;
  name: string;
  street: string;
  reference: string;
  /** Clave del SAT. */
  state: string;
  zip: string;
  /** Hora local, como "2026-12-31T09:30:00". */
  at: string;
};

export type Transfer = {
  company: Company;
  /** De donde sale. */
  zip: string | null;
  goods: {
    productId: string;
    name: string;
    sku: string;
    satCode: string;
    unitSatCode: string;
    symbol: string;
    quantity: Decimal;
    weightKg: Decimal;
    /** Su clave puede ser de material peligroso: se declara que no lo es. */
    maybeHazardous: boolean;
    /** Posición de su destino. */
    stop: number;
  }[];
  /** Sin ella es un traslado sin Carta Porte. */
  route?: {
    id: string;
    origin: Place;
    destinations: (Place & { km: Decimal })[];
    vehicle: {
      satConfig: string;
      grossTons: Decimal;
      plates: string;
      year: number;
      permitType: string;
      permitNumber: string | null;
      insurer: string;
      policyNumber: string;
    };
    driver: { name: string; taxId: string; licenseNumber: string };
  };
};

type Header = { folio: string; issuedAt: string; replacedUuid?: string };

const sum = (values: Decimal[]) => values.reduce((a, b) => a.plus(b), new Decimal(0));
const place = (code: "OR" | "DE", i: number) => `${code}${String(i + 1).padStart(6, "0")}`;

/** El traslado en ceros: la empresa se lo emite a sí misma. */
export function buildWaybillCfdi(
  { company, zip, goods, route }: Transfer,
  { folio, issuedAt, replacedUuid }: Header,
): { cfdi: Cfdi; missing: string[] } {
  const missing: string[] = [];
  const { Emisor, LugarExpedicion } = parties(company, null, "S01", missing);
  const products = [...Map.groupBy(goods, (g) => g.productId).values()].map((parts) => {
    const [{ name, sku, satCode, unitSatCode, symbol, weightKg, maybeHazardous }] = parts;
    const quantity = sum(parts.map((p) => p.quantity));
    return {
      sku,
      parts,
      weight: Decimal.max(quantity.times(weightKg).toDecimalPlaces(3), "0.001"),
      maybeHazardous,
      // El SAT pide los mismos datos en el concepto y en la mercancía.
      code: satCode,
      same: {
        Descripcion: clean(name, 1000),
        Cantidad: quantity.toFixed(),
        ClaveUnidad: unitSatCode,
        ...(symbol && { Unidad: clean(symbol, 20) }),
      },
    };
  });

  const location = (type: "Origen" | "Destino", id: string, p: Place, km?: Decimal): Location => ({
    TipoUbicacion: type,
    IDUbicacion: id,
    RFCRemitenteDestinatario: p.taxId || "XAXX010101000",
    NombreRemitenteDestinatario: clean(p.name, 254),
    FechaHoraSalidaLlegada: p.at,
    ...(km && { DistanciaRecorrida: km.toFixed(2) }),
    Domicilio: {
      ...(clean(p.street, 100) && { Calle: clean(p.street, 100) }),
      ...(clean(p.reference, 250) && { Referencia: clean(p.reference, 250) }),
      Estado: p.state,
      Pais: "MEX",
      CodigoPostal: p.zip,
    },
  });
  const complement = ({
    id,
    origin,
    destinations,
    vehicle,
    driver,
  }: typeof route & {}): Waybill => {
    // Dos entregas en el mismo lugar no suman distancia, pero el SAT no admite cero.
    const distances = destinations.map((d) => Decimal.max(d.km, "0.01"));
    return {
      Version: "3.1",
      IdCCP: id,
      TranspInternac: "No",
      TotalDistRec: sum(distances).toFixed(2),
      Ubicaciones: [
        location("Origen", place("OR", 0), origin),
        ...destinations.map((d, i) => location("Destino", place("DE", i), d, distances[i])),
      ],
      Mercancias: {
        PesoBrutoTotal: sum(products.map((p) => p.weight)).toFixed(3),
        UnidadPeso: "KGM",
        NumTotalMercancias: String(products.length),
        LogisticaInversaRecoleccionDevolucion: "Sí",
        Mercancia: products.map((p) => ({
          BienesTransp: p.code,
          ...p.same,
          ...(p.maybeHazardous && { MaterialPeligroso: "No" }),
          PesoEnKg: p.weight.toFixed(3),
          CantidadTransporta: [...Map.groupBy(p.parts, (g) => g.stop)].map(([stop, parts]) => ({
            Cantidad: sum(parts.map((g) => g.quantity)).toFixed(),
            IDOrigen: place("OR", 0),
            IDDestino: place("DE", stop),
          })),
        })),
        Autotransporte: {
          PermSCT: vehicle.permitType,
          // Así lo pide el SAT cuando no hace falta un permiso.
          NumPermisoSCT: vehicle.permitNumber || "Permiso no contemplado en el catálogo",
          IdentificacionVehicular: {
            ConfigVehicular: vehicle.satConfig,
            PesoBrutoVehicular: vehicle.grossTons.toFixed(2),
            PlacaVM: vehicle.plates,
            AnioModeloVM: String(vehicle.year),
          },
          Seguros: {
            AseguraRespCivil: vehicle.insurer,
            PolizaRespCivil: vehicle.policyNumber,
          },
        },
      },
      FiguraTransporte: [
        {
          TipoFigura: "01",
          RFCFigura: driver.taxId,
          NumLicencia: driver.licenseNumber,
          NombreFigura: clean(driver.name, 254),
        },
      ],
    };
  };

  return {
    missing,
    cfdi: {
      ...header(folio, issuedAt),
      SubTotal: "0",
      Moneda: "XXX",
      Total: "0",
      TipoDeComprobante: "T",
      Exportacion: "01",
      LugarExpedicion: zip || LugarExpedicion,
      ...(replacedUuid && { CfdiRelacionados: relate([{ type: "04", uuid: replacedUuid }]) }),
      Emisor,
      Receptor: {
        Rfc: Emisor.Rfc,
        Nombre: Emisor.Nombre,
        DomicilioFiscalReceptor: LugarExpedicion,
        RegimenFiscalReceptor: Emisor.RegimenFiscal,
        UsoCFDI: "S01",
      },
      Conceptos: products.map((p) => ({
        ClaveProdServ: p.code,
        ...(p.sku && { NoIdentificacion: clean(p.sku, 100) }),
        ...p.same,
        ValorUnitario: "0",
        Importe: "0",
        ObjetoImp: "01",
      })),
      ...(route && { Complemento: { Any: [{ "cartaporte31:CartaPorte": complement(route) }] } }),
    },
  };
}
