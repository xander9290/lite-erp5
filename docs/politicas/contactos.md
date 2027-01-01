# Contactos

Aprobado el 2026-12-29. Programado, salvo lo que aplica en ventas.

- **Obligatorio:** nombre y al menos un tipo (cliente, proveedor o ambos); al crearlo se enciende el de la lista desde la que se abrió.
- **RFC:** opcional. Si se captura, se valida el formato y no se repite en la empresa, salvo los RFC genéricos.
- **Nombre repetido:** se permite, con aviso.
- **Listas:** clientes y proveedores se ven por separado; quien es ambos aparece en las dos.
- **Direcciones:** varias por contacto; una es la principal. Cada una es fiscal, de entrega o ambas, y solo una puede ser fiscal. El estado se elige de una lista; en otro país queda vacío. Lleva referencias opcionales, como "portón verde".
- **Teléfonos:** se guardan limpios y se muestran como `+52 33 1234 5678`. Sin clave de país son de México, con 10 dígitos. Se comprueba que existan la lada y la clave de país, no que el número esté en servicio. No admiten extensión.
- **Personas de contacto:** varias, con nombre, puesto, teléfono y correo.
- **Baja:** se archiva, nunca se borra. Archivado no aparece en documentos nuevos, pero sí en los anteriores.
- **Vendedor asignado:** opcional. Todos los que pueden ver contactos ven todos.
- **Crédito:** límite y plazo de pago por cliente; sin crédito, es de contado. Se captura desde la fase 1 y se aplica desde ventas.
- **Plazo del proveedor:** cuánto da para pagarle; de ahí sale el vencimiento de sus facturas.
- **Plazos de pago:** catálogo de la empresa (Contado, 15 días, 30 días…). Se archivan, no se borran; usan el permiso de catálogos.
- **Crédito superado:** la venta requiere autorización de alguien con el permiso especial.
- **Público en general:** un contacto genérico por empresa.
- **Permisos:** ver, editar y, aparte, cambiar crédito y lista de precios.
