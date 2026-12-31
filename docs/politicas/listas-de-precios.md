# Listas de precios

Aprobado el 2026-12-29. Programado.

- **Contenido:** precio fijo por producto, sin impuestos; solo los productos que cambian. Puede haber varios precios según la cantidad mínima.
- **Descuento general:** porcentaje opcional sobre el precio base para lo que no tenga precio fijo.
- **Orden para elegir el precio:** 1) precio fijo con la mayor cantidad mínima alcanzada; 2) precio base menos el descuento general; 3) precio base.
- **Asignación:** una lista por cliente. Se puede guardar un cliente sin lista, pero no confirmarle ventas (ver ventas.md).
- **Decimales:** hasta 4 en el precio unitario; importes a 2.
- **Vigencia:** sin fechas; se activa o se archiva.
- **Archivar:** si la lista tiene clientes, se elige a qué lista pasan, para no bloquear sus ventas.
- **Captura:** los precios se editan producto por producto, para que una lista pueda tener miles.
- **Desde el producto:** una ventana muestra su precio en cada lista activa y permite cambiarlo, editar la lista o crear otra, según los permisos.
- **Precio y cantidad mínima:** mayores que cero; la cantidad respeta los decimales de la unidad.
- **Actualización masiva:** subir o bajar un porcentaje a todos los precios fijos, con vista previa. Redondea a 2 decimales, o a los que ya tuviera el precio. No cambia el descuento general.
- **Historial:** la auditoría guarda precio anterior, nuevo y quién lo cambió.
- **Clientes nuevos:** no toman ninguna lista; hay que asignarla.
- **Permisos:** ver listas, y editarlas con el mismo permiso que cambiar precios.
