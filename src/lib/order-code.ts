import { Prisma } from '@prisma/client';

// Letters and digits only, so the code stays readable on labels and the
// prefix can be matched safely when checking for already-used numbers.
export const ORDER_CODE_PREFIX_PATTERN = /^[A-Z0-9]{1,10}$/;

export function formatOrderCode(prefix: string, sequence: number): string {
  return `${prefix}-${sequence}`;
}

/** Prefix used when a tenant has none set: its invoice prefix cleaned to letters and digits, or "OD". */
export function defaultOrderCodePrefix(invoicePrefix: string | null | undefined): string {
  const cleaned = (invoicePrefix || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return cleaned || 'OD';
}

/**
 * Claims the tenant's next order code (e.g. "DC-1622") inside the order's
 * transaction. The tenant row update locks it, so concurrent orders never get
 * the same number. Every order gets one: a tenant without a prefix has the
 * default pinned on first use, so changing the invoice prefix later never
 * renames the codes already handed out.
 */
export async function claimOrderCode(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { orderCodePrefix: true, invoicePrefix: true } });
  if (!tenant) throw new Error('Tenant not found.');
  const prefix = tenant.orderCodePrefix || defaultOrderCodePrefix(tenant.invoicePrefix);

  const updated = await tx.tenant.update({
    where: { id: tenantId },
    data: { orderCodePrefix: prefix, orderCodeNextNumber: { increment: 1 } },
    select: { orderCodeNextNumber: true },
  });
  const code = formatOrderCode(prefix, updated.orderCodeNextNumber - 1);

  // A prefix switched back to one used before can land on a taken number;
  // jump past the highest used instead of failing the order.
  const taken = await tx.order.findFirst({ where: { tenantId, orderCode: code }, select: { id: true } });
  if (!taken) return code;
  const next = (await highestUsedOrderCode(tx, tenantId, prefix)) + 1;
  await tx.tenant.update({ where: { id: tenantId }, data: { orderCodeNextNumber: next + 1 } });
  return formatOrderCode(prefix, next);
}

/** Highest sequence already used with this prefix, so the counter is never set behind it. */
export async function highestUsedOrderCode(
  client: Prisma.TransactionClient,
  tenantId: string,
  prefix: string,
): Promise<number> {
  const rows = await client.$queryRaw<Array<{ max: number | null }>>`
    SELECT MAX(CAST(substring("orderCode" FROM CAST(${prefix.length + 2} AS INTEGER)) AS INTEGER)) AS max
    FROM "Order"
    WHERE "tenantId" = ${tenantId} AND "orderCode" ~ ${`^${prefix}-[0-9]+$`}
  `;
  return Number(rows[0]?.max ?? 0);
}

