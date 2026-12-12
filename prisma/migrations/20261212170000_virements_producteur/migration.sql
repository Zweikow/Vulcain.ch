-- Virements aux producteurs en dépôt-vente (suivi du solde des décomptes)
CREATE TABLE IF NOT EXISTS "ProducerPayment" (
    "id" TEXT NOT NULL,
    "producerId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "paidAt" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "ProducerPayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProducerPayment_producerId_month_idx" ON "ProducerPayment"("producerId", "month");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProducerPayment_producerId_fkey') THEN
        ALTER TABLE "ProducerPayment" ADD CONSTRAINT "ProducerPayment_producerId_fkey"
            FOREIGN KEY ("producerId") REFERENCES "Producer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;
