# Productos

Aprobado el 2026-12-29. Programado, salvo lo marcado para la fase 2.

- **Obligatorio:** nombre, tipo y unidad.
- **Tipo:** bien (lleva existencias) o servicio (no lleva).
- **SKU:** único en la empresa. Vacío se genera con folio, como `PROD-00001`.
- **Código de barras:** opcional y único en la empresa.
- **Nombre repetido:** se permite, con aviso.
- **Categoría:** opcional, con hasta cuatro niveles que se muestran como `Bebidas / Refrescos / Cola`. Ninguna queda dentro de sí misma y no se archiva mientras tenga subcategorías activas. Filtrar por una incluye las de abajo.
- **Peso y material especial:** opcionales; los pide la [Carta Porte](carta-porte.md).
- **Uso:** "se vende" y "se compra"; al menos uno, salvo en un bien con receta.
- **Receta:** en un platillo, lo que gasta uno; en un bien, lo que lleva una tanda y cuánto rinde. Un bien con receta no lleva lote ni serie.
- **Precio base:** en la moneda de la empresa y sin impuestos; la pantalla muestra también el precio con impuestos. En cero se permite, con aviso.
- **Impuestos:** uno o varios; los productos nuevos toman el predeterminado de la empresa.
- **Costo:** no se captura; lo calcula Inventario. Solo lo ve quien tenga el permiso de costos.
- **Baja:** se archiva, nunca se borra.
- **Tipo y unidad:** no cambian una vez que el producto tiene movimientos.
- **Seguimiento:** ninguno, por lote o por número de serie; tampoco cambia con movimientos. Reglas en `inventario.md`.
- **Decimales:** según la unidad (kilos sí, piezas no).
- **Variantes:** no hay; cada combinación es un producto con su SKU.
- **Documentos:** guardan su propia copia del nombre, precio e impuestos.
- **Unidades, categorías e impuestos:** se archivan, no se borran. Archivados se conservan donde ya se usan, pero no se eligen de nuevo. Tienen su propio permiso de ver y editar.
- **Modificadores, recetas, botones y agotados:** solo para cajas de restaurante. Ver [Modo restaurante](restaurante.md).
- **Duplicar:** abre un alta con los datos del producto, también su receta, modificadores y unidades de compra; nada se crea hasta guardar. No se copian el SKU, el código de barras, las existencias ni los precios por lista, ni lo que ya esté archivado. Sin permiso de precios, el precio queda en cero. Ventas y compras no se duplican por ahora.
- **Importar desde Excel:** crea y actualiza hasta 1,000 productos por archivo; el SKU dice cuál es cada uno. Una celda vacía no cambia nada. Unidad, categoría e impuestos deben existir. Se revisa antes de guardar y es todo o nada: con un error no entra ninguno. Recetas, modificadores y unidades de compra no se importan.
- **Permisos:** ver, editar y, aparte, cambiar precios.

## Para la fase 2
- Equivalencias entre unidades por producto (caja = 12 piezas): hechas, ver `compras.md`.
