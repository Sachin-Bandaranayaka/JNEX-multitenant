import { describe, expect, it, vi } from 'vitest';
import { claimOrderCode, defaultOrderCodePrefix, formatOrderCode, ORDER_CODE_PREFIX_PATTERN } from '../order-code';

function txWith(
  tenant: { orderCodePrefix: string | null; invoicePrefix?: string | null; orderCodeNextNumber: number },
  { taken = false, highest = 0 } = {},
) {
  let next = tenant.orderCodeNextNumber;
  return {
    tenant: {
      findUnique: vi.fn().mockResolvedValue({ invoicePrefix: null, ...tenant }),
      update: vi.fn().mockImplementation(async ({ data }: any) => {
        if (typeof data.orderCodeNextNumber === 'number') next = data.orderCodeNextNumber;
        else next += 1;
        return { orderCodeNextNumber: next };
      }),
    },
    order: { findFirst: vi.fn().mockResolvedValue(taken ? { id: 'o1' } : null) },
    $queryRaw: vi.fn().mockResolvedValue([{ max: highest }]),
  } as any;
}

describe('order codes', () => {
  it('claims the configured next number and advances the counter', async () => {
    const tx = txWith({ orderCodePrefix: 'DC', orderCodeNextNumber: 1628 });
    await expect(claimOrderCode(tx, 't1')).resolves.toBe('DC-1628');
    expect(tx.tenant.update).toHaveBeenCalledWith(expect.objectContaining({ data: { orderCodePrefix: 'DC', orderCodeNextNumber: { increment: 1 } } }));
  });

  it('gives tenants without a prefix one from their invoice prefix and pins it', async () => {
    const tx = txWith({ orderCodePrefix: null, invoicePrefix: 'jx-', orderCodeNextNumber: 1 });
    await expect(claimOrderCode(tx, 't1')).resolves.toBe('JX-1');
    expect(tx.tenant.update).toHaveBeenCalledWith(expect.objectContaining({ data: { orderCodePrefix: 'JX', orderCodeNextNumber: { increment: 1 } } }));
  });

  it('falls back to OD when there is no usable invoice prefix', async () => {
    await expect(claimOrderCode(txWith({ orderCodePrefix: null, orderCodeNextNumber: 7 }), 't1')).resolves.toBe('OD-7');
    expect(defaultOrderCodePrefix('--')).toBe('OD');
    expect(defaultOrderCodePrefix('verylongprefix')).toBe('VERYLONGPR');
  });

  it('skips past numbers already used under the same prefix', async () => {
    const tx = txWith({ orderCodePrefix: 'DC', orderCodeNextNumber: 5 }, { taken: true, highest: 40 });
    await expect(claimOrderCode(tx, 't1')).resolves.toBe('DC-41');
    expect(tx.tenant.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { orderCodeNextNumber: 42 } }));
  });

  it('formats and validates prefixes', () => {
    expect(formatOrderCode('DC', 1622)).toBe('DC-1622');
    expect(ORDER_CODE_PREFIX_PATTERN.test('DC')).toBe(true);
    expect(ORDER_CODE_PREFIX_PATTERN.test('JNEX-Mn')).toBe(false);
  });
});
