-- Producteur payé en pourcentage du prix de vente (ex. Jacques Perritaz : 20 %).
-- Prix d'achat = tarif appliqué au client (privé ou pro) moins ce pourcentage.
ALTER TABLE "Producer" ADD COLUMN IF NOT EXISTS "purchaseDiscountPercent" INTEGER;
