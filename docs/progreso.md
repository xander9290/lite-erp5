# Progreso

Al 2027-01-01, commit `f1c3986`. Las reglas de cada módulo están en [políticas](politicas/).

## Programado

- **Base:** empresas, sucursales, usuarios, roles, campos personalizados e historial.
- **Contactos, Productos y Listas de precios.**
- **Inventario:** existencias, lotes y series, ubicaciones, traspasos en dos tiempos y preparados.
- **Compras y Ventas:** con devoluciones, surtido por etapas y cobros.
- **Facturación:** de clientes y proveedores, global, notas de crédito, pagos y Carta Porte.
- **Flota y Distribución:** vehículos, servicios, viajes, entregas con foto y firma.
- **Punto de venta:** cajas, turnos, corte, cobro, ticket, devoluciones, clave de supervisor y monitor de ventas, con lo pendiente por cobrar y los retiros.
- **Restaurante:** mesas, cuentas, cambio de servicio, número de orden, comandas con su avance, áreas de preparación, recetas, propinas, domicilios y repartidores.
- **Puente de dispositivos:** impresoras, cajón y báscula.
- **Importar desde Excel:** productos.
- **Duplicar:** productos y roles, desde el engrane de su hoja.
- **Buscar en las listas:** Enter fija una búsqueda como etiqueta y la siguiente suma sus registros.
- **Exportar a Excel:** cualquier lista, con sus filtros, hasta 5,000 registros.

## Sigue

1. Importar contactos y, después, existencias iniciales como un ajuste en borrador. Seguir el ejemplo de productos (`src/modules/products/import.ts`) y sacar lo común al hacer el tercero.
2. Decidir cómo duplicar ventas y compras.

## Falta probar

- Impresora, cajón y báscula reales, y el puente en Windows. Solo se han simulado.
- Timbrar desde la caja y una Carta Porte, cuando SW entregue timbres de prueba.

## Por decidir con el contador

- Redondeo de impuestos.
- Un traslado por viaje con varios clientes.
- Si una entrega local necesita solo la factura de venta.

## Antes de usarlo en un negocio

- Base de producción aparte, en un servidor, con `npx prisma migrate deploy`.
- Respaldos automáticos: no hay.
