-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "state" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "specialCargo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "weightKg" DECIMAL(12,4);


-- El estado ahora se elige de una lista: se acomoda lo ya escrito.
UPDATE "ContactAddress" a SET "state" = s.name
FROM (VALUES ('Aguascalientes'), ('Baja California'), ('Baja California Sur'), ('Campeche'), ('Chiapas'),
  ('Chihuahua'), ('Ciudad de México'), ('Coahuila'), ('Colima'), ('Durango'), ('Estado de México'),
  ('Guanajuato'), ('Guerrero'), ('Hidalgo'), ('Jalisco'), ('Michoacán'), ('Morelos'), ('Nayarit'),
  ('Nuevo León'), ('Oaxaca'), ('Puebla'), ('Querétaro'), ('Quintana Roo'), ('San Luis Potosí'), ('Sinaloa'),
  ('Sonora'), ('Tabasco'), ('Tamaulipas'), ('Tlaxcala'), ('Veracruz'), ('Yucatán'), ('Zacatecas')) s(name)
WHERE translate(lower(trim(a."state")), 'áéíóú', 'aeiou') = translate(lower(s.name), 'áéíóú', 'aeiou');
