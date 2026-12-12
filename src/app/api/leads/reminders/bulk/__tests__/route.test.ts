import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../route';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  findLeads: vi.fn(),
  findReminders: vi.fn(),
  cancelMany: vi.fn(),
  createMany: vi.fn(),
  updateLeads: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.session }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
  getScopedPrismaClient: () => ({
    lead: { findMany: mocks.findLeads },
    leadReminder: { findMany: mocks.findReminders },
  }),
  prisma: {
    $transaction: mocks.transaction,
  },
}));

const leadA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const leadB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const closedLead = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({
    user: { id: 'admin-1', tenantId: 'tenant-1', role: 'ADMIN', permissions: [] },
  });
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      leadReminder: {
        updateMany: mocks.cancelMany,
        createMany: mocks.createMany,
      },
      lead: {
        updateMany: mocks.updateLeads,
      },
    }),
  );
});

describe('POST /api/leads/reminders/bulk', () => {
  it('schedules bulk reminders for open leads and skips closed ones', async () => {
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    mocks.findLeads.mockResolvedValue([
      { id: leadA, userId: 'staff-1' },
      { id: leadB, userId: 'staff-2' },
    ]);

    const req = new Request('http://localhost/api/leads/reminders/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'schedule',
        leadIds: [leadA, leadB, closedLead],
        remindAt: futureIso,
        note: 'Morning follow-up batch',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      scheduled: 2,
      skipped: 1,
      note: 'Morning follow-up batch',
    });

    expect(mocks.cancelMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-1',
          leadId: { in: [leadA, leadB] },
          status: 'PENDING',
        },
      }),
    );
    expect(mocks.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          tenantId: 'tenant-1',
          leadId: leadA,
          assignedUserId: 'staff-1',
          note: 'Morning follow-up batch',
        }),
        expect.objectContaining({
          tenantId: 'tenant-1',
          leadId: leadB,
          assignedUserId: 'staff-2',
          note: 'Morning follow-up batch',
        }),
      ],
    });
  });

  it('rejects past reminder timestamps', async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const req = new Request('http://localhost/api/leads/reminders/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'schedule',
        leadIds: [leadA],
        remindAt: pastIso,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
