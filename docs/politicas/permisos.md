# Permisos

Aprobado el 2026-12-29.

## Ya programado
- Usuario → rol → permisos, con un rol por usuario en cada empresa.
- Se comprueban en el servidor y los cambios aplican de inmediato.
- Nadie concede permisos que no tiene ni cambia su propio acceso.
- El rol Administrador tiene todo y no se edita.
- Crear o modificar un rol queda en la auditoría.
- El rol se edita en una tabla de módulos por acciones; cada módulo muestra solo las suyas.
- Los permisos especiales van aparte. Existen el de crédito y lista de precios del cliente, y el de cambiar precios y listas.
- Los documentos tienen además "Confirmar", que incluye cancelar confirmados.
- Ver y capturar costos es un permiso especial.
- Ventas tiene cinco especiales: precio libre y descuento, vender bajo costo, superar crédito, cobros y márgenes.
- **Ver facturación de clientes** es un especial: abre Facturas de venta, Por cobrar y Cobros de toda la empresa. Cobrar, timbrar y cancelar facturas lo incluyen. Sin él, un vendedor solo abre, imprime y descarga las facturas y notas de crédito de las ventas de su sucursal.
- Marcar "Editar" o "Confirmar" activa también "Ver".
- Un rol se puede duplicar.

## Pendiente
- Nada por ahora.

## Fuera de alcance
- Permisos por usuario: se duplica el rol.
- Permisos por campo, salvo los especiales.
- Reglas programables por registro. "Solo sus clientes" o "solo su almacén" (por sucursal ya existe) serían opciones concretas del rol.
