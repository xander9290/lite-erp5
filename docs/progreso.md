# Progreso

Al 2027-01-02. Las reglas de cada módulo están en [políticas](politicas/).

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
- **Por cobrar y Por pagar:** por cliente o proveedor, con la antigüedad del saldo; al abrir uno, sus documentos. Ventas y Por cobrar se filtran por contado o crédito.
- **Exportar a Excel:** cualquier lista, con sus filtros, hasta 5,000 registros.

## Sigue

Prompt para la siguiente sesión:

> Haz la importación de contactos desde Excel, siguiendo la de productos (`src/modules/products/import.ts` y su pantalla): plantilla, revisión antes de guardar y todo o nada. Antes de programar, propón las columnas (clientes y proveedores, datos fiscales, crédito y plazo, dirección) y qué identifica a cada contacto para no duplicarlo.

Después:

1. Importar existencias iniciales como un ajuste en borrador, y ahí sacar lo común de las tres importaciones.
2. Decidir cómo duplicar ventas y compras.
3. Crear con el usuario los roles de control de ingresos y de cobranza; hoy solo existe Administrador.

Si `npm test` falla por tiempo agotado es por carga del equipo: repetir en dos partes, `npx vitest run --shard=1/2 --maxWorkers=2` y `--shard=2/2`.

## Falta probar

- Impresora, cajón y báscula reales, y el puente en Windows. Solo se han simulado.
- En SW, ya con timbres de prueba: Carta Porte, complemento de varias facturas, sustituir, IVA 0 % y retenciones.

## Evaluación para producción

Pedida por el usuario: no hacerla todavía. Claude la propone cuando crea que el ERP ya está completo: sin pendientes en "Sigue" y sin funciones a medias. Empieza solo con su visto bueno.

En navegador, con el teclado, como un negocio nuevo en una base temporal; cada fase usa lo que dejó la anterior:

1. **Arranque:** empresa, sucursales, roles por departamento, catálogos, contactos, productos, importar y precios.
2. **Compras e inventario:** compra, recepción, factura, pago, ajustes, lotes y traspasos.
3. **Ventas y cobranza:** contado, crédito y su límite, cobros parciales, devoluciones y Por cobrar.
4. **Punto de venta y restaurante:** turno, mesas, cocina, domicilios, retiros y corte.
5. **Distribución y flotilla:** surtido, viaje, entrega con firma y regreso.
6. **Facturación en SW de prueba:** todos los comprobantes, también los de "Falta probar".
7. **Cierre:** que cuadren existencias, saldos y cortes; permisos de cada rol, dos personas a la vez, celular y miles de registros.

En cada fase se intenta también lo que no se debe poder y los importes se comparan con cálculos aparte. Al final, un reporte por gravedad: impide lanzar, conviene arreglar o detalle. Los errores se muestran antes de corregirlos.

## Por decidir con el contador

- Redondeo de impuestos.
- Un traslado por viaje con varios clientes.
- Si una entrega local necesita solo la factura de venta.

## Antes de usarlo en un negocio

- Base de producción aparte, en un servidor, con `npx prisma migrate deploy`.
- Respaldos automáticos: no hay.
