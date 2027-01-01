-- Los folios nuevos llevan diagonales: "MTZ/VTA/00001". El SKU de los productos sigue igual.
UPDATE "Sequence" SET "prefix" = left("prefix", -1) || '/' WHERE "prefix" LIKE '%-' AND "key" <> 'product';
