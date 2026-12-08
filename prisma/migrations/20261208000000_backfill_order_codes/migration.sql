-- Every order gets a short per-tenant order code (e.g. "DC-1622"), printed on
-- the invoice. Tenants without an order code prefix take one from their
-- invoice prefix (letters and digits only, max 10), or "OD" when that is empty.
-- Only fills NULL codes; existing codes are left exactly as they are.

UPDATE "Tenant"
SET "orderCodePrefix" = COALESCE(
  NULLIF(LEFT(regexp_replace(upper(COALESCE("invoicePrefix", '')), '[^A-Z0-9]', '', 'g'), 10), ''),
  'OD'
)
WHERE "orderCodePrefix" IS NULL OR "orderCodePrefix" = '';

-- Start each tenant above both its counter and any code already used with its prefix.
WITH starts AS (
  SELECT
    t.id AS "tenantId",
    t."orderCodePrefix" AS prefix,
    GREATEST(
      t."orderCodeNextNumber",
      COALESCE((
        SELECT MAX(CAST(substring(o."orderCode" FROM length(t."orderCodePrefix") + 2) AS INTEGER))
        FROM "Order" o
        WHERE o."tenantId" = t.id
          AND o."orderCode" ~ ('^' || t."orderCodePrefix" || '-[0-9]+$')
      ), 0) + 1
    ) AS start
  FROM "Tenant" t
),
numbered AS (
  SELECT
    o.id,
    s.prefix || '-' || (s.start - 1 + ROW_NUMBER() OVER (PARTITION BY o."tenantId" ORDER BY o."createdAt", o.number)) AS code
  FROM "Order" o
  JOIN starts s ON s."tenantId" = o."tenantId"
  WHERE o."orderCode" IS NULL
)
UPDATE "Order" o
SET "orderCode" = n.code
FROM numbered n
WHERE o.id = n.id;

-- Move each counter past the highest number now in use.
UPDATE "Tenant" t
SET "orderCodeNextNumber" = GREATEST(
  t."orderCodeNextNumber",
  COALESCE((
    SELECT MAX(CAST(substring(o."orderCode" FROM length(t."orderCodePrefix") + 2) AS INTEGER))
    FROM "Order" o
    WHERE o."tenantId" = t.id
      AND o."orderCode" ~ ('^' || t."orderCodePrefix" || '-[0-9]+$')
  ), 0) + 1
);
