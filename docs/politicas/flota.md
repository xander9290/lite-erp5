# Flota

Aprobado y programado el 2026-12-31.

## Alcance
- Vehículos, choferes y la bitácora de servicios de los vehículos. No mueven existencias ni cambian las ventas; los usará Distribución.
- Se archivan, no se borran, y sus cambios quedan en el historial.

## Vehículos
- **Obligatorios:** nombre o número económico y placas. Las placas no se repiten en la empresa y se guardan sin guiones ni espacios, como las pide el SAT.
- **Opcionales:** marca, modelo, año, capacidad de carga en kg, kilometraje actual y chofer habitual, que solo será una propuesta en cada viaje.

## Choferes
- **Obligatorio:** nombre. **Opcionales:** teléfono, RFC, y número, tipo y vencimiento de la licencia.
- No necesitan usuario. Si tienen uno, se liga; un usuario solo puede ser un chofer.

## Datos para Carta Porte
- **Vehículo:** configuración del SAT, peso bruto en toneladas, tipo y número de permiso SICT, y aseguradora, póliza y vencimiento del seguro de responsabilidad civil. También el año.
- **Chofer:** RFC y número de licencia.
- Son opcionales: la hoja dice cuáles faltan y deja guardar.
- Las configuraciones son las que no llevan remolque: VL, C2 y C3.

## Servicios
- **Obligatorios:** vehículo, fecha (no futura), tipo y descripción. **Tipos:** preventivo, correctivo, llantas, verificación y otro.
- **Opcionales:** kilometraje, taller (un proveedor), factura o nota, costo, y próximo servicio por fecha, por kilometraje o ambos.
- El costo es informativo: no crea deuda. La factura del taller se captura en Facturas de proveedor. No descuenta refacciones del almacén.
- Se corrigen o se anulan, no se borran. Un anulado no cuenta en el gasto ni en los avisos.
- **Próximo servicio:** cuenta el que dice el último servicio de cada tipo; el vehículo muestra el más urgente. Por kilometraje avisa desde 1,000 km antes.
- **Kilometraje actual:** se escribe en el vehículo y sube solo si un servicio registra uno mayor. Con Distribución lo actualizarán los viajes.

## Vencimientos
- Licencia y póliza se muestran vigentes, por vencer (30 días o menos) o vencidas. El día del vencimiento todavía valen.
- Solo avisan. En Distribución se decide si impiden un viaje.

## Permisos
- "Ver" y "Editar" de Flota, los mismos para vehículos, choferes y servicios.

## Fuera de alcance
- Remolques, combustible, multas, refacciones de almacén, GPS y nómina de choferes.
- Viajes y bitácora: son de Distribución.
