-- Echantillons : sorties de stock sans vente (dégustation, casse, cadeau),
-- comptées sur le décompte dépôt-vente sans être payées au producteur.
ALTER TYPE "StockMovementReason" ADD VALUE IF NOT EXISTS 'DEGUSTATION';
ALTER TYPE "StockMovementReason" ADD VALUE IF NOT EXISTS 'CASSE';
ALTER TYPE "StockMovementReason" ADD VALUE IF NOT EXISTS 'CADEAU';

ALTER TABLE "StockMovement" ADD COLUMN IF NOT EXISTS "note" TEXT;
