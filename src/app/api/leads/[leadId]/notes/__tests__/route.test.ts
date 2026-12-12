import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../route';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  findLead: vi.fn(),
  createNote: vi.fn(),
  updateLead: vi.fn(),
  updateOrder: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.session }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
  getScopedPrismaClient: () => ({
    lead: { findFirst: mocks.findLead },
  }),
  prisma: {
    $transaction: mocks.transaction,
  },
}));

const params = { params: Promise.resolve({ leadId: 'lead-1' }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({
    user: { id: 'user-1', tenantId: 'tenant-1', role: 'TEAM_MEMBER', permissions: ['EDIT_LEADS'] },
  });
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      leadNote: { create: mocks.createNote },
      lead: { update: mocks.updateLead },
      order: { update: mocks.updateOrder },
    }),
  );
  mocks.createNote.mockImplementation(async ({ data }) => ({
    id: 'note-1',
    createdAt: new Date('2026-12-12T06:00:00Z'),
    ...data,
  }));
});

describe('POST /api/leads/[leadId]/notes', () => {
  it('logs internal call notes even after an order has shipped without touching Order.notes', async () => {
    mocks.findLead.mockResolvedValue({
      id: 'lead-1',
      userId: 'user-1',
      notes: 'Deliver before 5pm',
      csvData: { name: 'Nimal', notes: 'Deliver before 5pm' },
      order: {
        id: 'order-1',
        status: 'SHIPPED',
        notes: 'Deliver before 5pm',
        shippedAt: new Date('2026-12-11T10:00:00Z'),
        trackingNumber: 'WB12345',
      },
    });

    const req = new Request('http://localhost/api/leads/lead-1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_internal',
        content: 'Customer called asking for tracking number',
      }),
    });

    const res = await POST(req, params);
    expect(res.status).toBe(201);
    expect(mocks.createNote).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 'tenant-1',
          leadId: 'lead-1',
          type: 'INTERNAL',
          content: 'Customer called asking for tracking number',
        }),
      }),
    );
    expect(mocks.updateLead).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      data: { internalNotes: 'Customer called asking for tracking number' },
    });
    expect(mocks.updateOrder).not.toHaveBeenCalled();
  });

  it('blocks editing delivery/invoice notes once an order has shipped', async () => {
    mocks.findLead.mockResolvedValue({
      id: 'lead-1',
      userId: 'user-1',
      notes: 'Original label note',
      csvData: { notes: 'Original label note' },
      order: {
        id: 'order-1',
        status: 'SHIPPED',
        notes: 'Original label note',
        shippedAt: new Date('2026-12-11T10:00:00Z'),
        trackingNumber: 'WB12345',
      },
    });

    const req = new Request('http://localhost/api/leads/lead-1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_delivery',
        content: 'Changed after courier pickup',
      }),
    });

    const res = await POST(req, params);
    expect(res.status).toBe(409);
    expect(mocks.updateLead).not.toHaveBeenCalled();
    expect(mocks.updateOrder).not.toHaveBeenCalled();
  });

  it('updates Lead.notes, csvData.notes (preserving other keys), and unshipped Order.notes', async () => {
    mocks.findLead.mockResolvedValue({
      id: 'lead-1',
      userId: 'user-1',
      notes: 'Old note',
      internalNotes: 'Private staff note',
      csvData: { name: 'Sunil', phone: '0712223333', notes: 'Old note' },
      order: {
        id: 'order-1',
        status: 'CONFIRMED',
        notes: 'Old note',
        shippedAt: null,
        trackingNumber: null,
      },
    });

    const req = new Request('http://localhost/api/leads/lead-1/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_delivery',
        content: 'Near temple junction',
      }),
    });

    const res = await POST(req, params);
    expect(res.status).toBe(200);
    expect(mocks.updateLead).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      data: {
        notes: 'Near temple junction',
        csvData: {
          name: 'Sunil',
          phone: '0712223333',
          notes: 'Near temple junction',
        },
      },
    });
    expect(mocks.updateOrder).toHaveBeenCalledWith({
      where: { id: 'order-1' },
      data: { notes: 'Near temple junction' },
    });
    expect(mocks.createNote).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'DELIVERY',
          content: 'Near temple junction',
        }),
      }),
    );
  });
});
