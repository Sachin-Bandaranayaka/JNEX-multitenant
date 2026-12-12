-- Ensure Lead.notes (delivery/invoice note) and Lead.internalNotes (latest internal call summary) exist.
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "internalNotes" TEXT;

DO $$
BEGIN
  CREATE TYPE "LeadNoteType" AS ENUM ('INTERNAL', 'DELIVERY');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "LeadNote" (
  "id" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "type" "LeadNoteType" NOT NULL DEFAULT 'INTERNAL',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leadId" TEXT NOT NULL,
  "authorId" TEXT,
  "tenantId" TEXT NOT NULL,
  CONSTRAINT "LeadNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LeadNote_tenantId_leadId_createdAt_idx"
  ON "LeadNote"("tenantId", "leadId", "createdAt");
CREATE INDEX IF NOT EXISTS "LeadNote_leadId_createdAt_idx"
  ON "LeadNote"("leadId", "createdAt");

DO $$
BEGIN
  ALTER TABLE "LeadNote"
    ADD CONSTRAINT "LeadNote_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "LeadNote"
    ADD CONSTRAINT "LeadNote_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "LeadNote"
    ADD CONSTRAINT "LeadNote_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Backfill Lead.notes from csvData->>'notes' / csvData->>'customer_notes' where missing.
UPDATE "Lead"
SET "notes" = COALESCE(
  NULLIF(BTRIM("csvData"->>'notes'), ''),
  NULLIF(BTRIM("csvData"->>'customer_notes'), '')
)
WHERE ("notes" IS NULL OR BTRIM("notes") = '')
  AND jsonb_typeof("csvData") = 'object'
  AND COALESCE(
    NULLIF(BTRIM("csvData"->>'notes'), ''),
    NULLIF(BTRIM("csvData"->>'customer_notes'), '')
  ) IS NOT NULL;

-- Seed initial LeadNote history entries for existing delivery notes.
INSERT INTO "LeadNote" ("id", "content", "type", "createdAt", "leadId", "authorId", "tenantId")
SELECT
  'legacy_note_' || l."id",
  l."notes",
  'DELIVERY'::"LeadNoteType",
  l."createdAt",
  l."id",
  l."userId",
  l."tenantId"
FROM "Lead" l
WHERE l."notes" IS NOT NULL
  AND BTRIM(l."notes") <> ''
  AND NOT EXISTS (
    SELECT 1 FROM "LeadNote" n WHERE n."leadId" = l."id"
  );
