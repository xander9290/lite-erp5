-- Número de orden de restaurante; las ventas anteriores se quedan sin él.
ALTER TABLE "Sale" ADD COLUMN "orderNumber" INTEGER;
