# lite-erp5

ERP flexible y personalizable que no imita a Odoo: módulos fijos en código, flexibilidad por configuración en la base de datos.

## Reglas
- Escribe lo mínimo que resuelva lo pedido. Nada "por si acaso".
- Antes de crear algo, busca si ya existe en `src/core/`, `src/ui/` o el módulo.
- No crees abstracciones hasta tener tres usos reales.
- No agregues dependencias sin preguntar.
- Lee solo los archivos necesarios.
- Respuestas cortas, sin repetir código que ya está en el diff.

## Stack
Next.js 16, React 19, TypeScript estricto, PostgreSQL, Prisma 7, Zod, React Hook Form, Tailwind 4, daisyUI, lucide-react, Better Auth, pg-boss, Vitest, Playwright.

La API de Next cambió: consulta `node_modules/next/dist/docs/` antes de usar algo dudoso. Prisma queda en 7 porque Better Auth no admite 8.

## Interfaz
- Piensa en el usuario hábil con el teclado: cada proceso debe poder hacerse sin el mouse, y tras cada acción el foco queda donde sigue el trabajo (como Agregar línea, que lo lleva a la primera columna).
- En una hoja, Enter avanza de campo (`focusNext`, `src/ui/focus.ts`): al final de la última línea agrega otra y en una línea vacía pasa a Guardar. Un formulario de captura lleva `successHref` solo al crear, y así empieza con el foco en su primer campo.
- Sigue la apariencia Zephyr de lite-erp4 (`src/app/globals.css`, claro y oscuro). Usa los colores del tema (`primary`, `base-200`…), nunca valores fijos.
- Listas: `sort` en la columna y `dates` en `DataTable`; la consulta los aplica con `sortBy` y `inDates` (`@db.Date`) o `inDays` (con hora), de `src/core/list.ts`. Lo que se busca va con `matching(params, (q) => [...])`, que junta las búsquedas fijadas con Enter; la lista se recuerda al volver por la ruta o el menú, hasta salir del módulo (`src/ui/list-memory.ts`). El botón Excel sale solo: la consulta pagina con `pageArgs`, y `numeric` en la columna la exporta como número.
- Cada pantalla es una `Sheet` (`src/ui/sheet.tsx`): ruta a la izquierda y acciones a la derecha, siempre visibles; solo se desplaza el cuerpo. Con `fill` para listas. Las hojas relacionadas van en `below`.
- `Form` agrupa por `section` en recuadros y pone las líneas en pestañas (y un `textarea` con `tab`). Etiqueta al lado del campo; los sí/no son interruptores.
- Campos con tipo: `money`, `quantity`, `percent`, `integer` y `number` (`NumberField`, con `places` según la unidad), `date` (`DateField`), `pin` (clave corta) y `phone` (`PhoneField`; se guarda como `+523312345678` con `optionalPhone` y se muestra con `formatPhone`). `textarea` para texto largo. `select` solo para opciones fijas; un registro se elige con `search`, con `options` si la página ya los trae o con una consulta si son muchos. Nunca `inputMode` ni `type="date"` sueltos.
- `Form` avisa al salir con cambios sin guardar; lo que navega sin un enlace pasa por `leave` (`src/ui/leave-warning.tsx`).
- Un documento confirmado o cancelado no se pinta como formulario: `Facts`, `Rows` y `Amounts` (`src/ui/document-view.tsx`).
- Acciones ocasionales de un registro: en `more` de su `Sheet` (menú del engrane), con `duplicate` para Duplicar. Las de uso diario, en `tools`.
- Cada registro lleva `HistoryButton` en `more`, para quien tenga `audit.read`. Un dato nuevo que se audite necesita su etiqueta en `src/modules/admin/history.ts`.
- Un registro ya creado lleva `create` en su `Sheet` (botón Nuevo), para quien pueda crearlos.
- La `Sheet` pone el título de la pestaña; una pantalla sin hoja lleva su `<title>`.
- Guardar no saca del registro; en una ventana (`FormWindow`) usa `onSaved`.
- En `status` de la `Sheet` van las etapas (`Steps`) y los enlaces a otros registros (`Related`).
- Los documentos se imprimen con `PrintLink` desde `src/app/imprimir/`, al momento y sin guardar archivos.
- Botón principal `btn-primary`; los demás, `btn-secondary` o `btn-ghost`. Tamaño `sm` dentro de las hojas.
- Íconos de `lucide-react`. Una aplicación o menú nuevo se agrega en `src/app/(erp)/apps.ts`.

## Entorno
- Mac. La app corre en el host; PostgreSQL, en Docker (`liteerp5_dev`, puerto 5433). No toques los contenedores de lite-erp4.
- Primera vez: `cp .env.example .env` y define `BETTER_AUTH_SECRET`; luego `npm install`, `npm run db:up`, `npx prisma migrate dev`, `npm run db:seed`.
- Timbrado: `SW_SAPIEN_ENV` (`test` o `production`) y `SW_SAPIEN_TOKEN` en `.env`.
- Fotos y firmas de entregas: `CLOUDINARY_URL` en `.env` (`src/core/cloudinary.ts`).
- Diario: `npm run db:up` y `npm run dev`.
- Antes de terminar: `npm run typecheck`, `npm run lint`, `npm test` (usa la base `erp_test`).

## Arquitectura
- Sin ORM propio, generadores de código ni módulos instalables. Prisma directo.
- `src/app/`: rutas y pantallas, sin lógica de negocio.
- `src/core/`: sesión, permisos, folios, auditoría, dinero.
- `src/ui/`: una sola tabla y un solo formulario reutilizables, más los campos m2o, o2m y m2m.
- `src/modules/<modulo>/`: `actions.ts` (con `action()` de core: valida y revisa permisos), `service.ts` (reglas y transacciones), `queries.ts`, `schemas.ts`, `components/`, `index.ts`.
- Campos personalizados: `resolveCustom` (`src/core/custom-fields.ts`) valida en el servicio y `customFormFields` (`src/ui/custom-fields.ts`) los pinta. Para otro registro: columna `custom` y un valor más en `CustomFieldEntity`.
- Un módulo solo importa de otro a través de su `index.ts`. Un componente cliente que necesite una acción de otro módulo la recibe de la página como prop.
- Configurable en la base de datos: módulos activos, campos personalizados (JSONB), roles, folios, impuestos, precios, plantillas de impresión, aprobaciones simples y vistas guardadas. Las reglas centrales van en código.

## Reglas de negocio
- Políticas aprobadas por módulo en `docs/politicas/`. Lee la del módulo antes de programarlo.
- Las existencias se calculan a partir de movimientos que no se editan; se corrigen con un movimiento inverso. Otros módulos mueven existencias solo con `postStock` y `cancelStock` de Inventario.
- Documentos: borrador, confirmado, cancelado. Los confirmados no se borran.
- Los folios de documentos salen de `documentFolio` (`src/core/sequence.ts`): `COB/00001` o, si se le da su almacén, con el código de la sucursal: `MTZ/VTA/00001`.
- Un documento es de la sucursal de su almacén. Lo que lo crea o cambia usa `assertWarehouse` o `assertBranch` (`src/core/branch.ts`).
- Dinero y cantidades en `Decimal`, nunca `float`. Usa `src/core/money.ts`.
- Todo registro operativo lleva `companyId`, comprobado en el servidor.
- Los permisos se validan en el servidor.
