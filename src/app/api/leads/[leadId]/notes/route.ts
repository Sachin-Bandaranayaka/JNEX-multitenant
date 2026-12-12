import { authOptions } from '@/lib/auth';
import { extractDeliveryNote, extractInternalNote, mergeCsvDataWithNote } from '@/lib/lead-notes';
import { getScopedPrismaClient, prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const noteActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add_internal'),
    content: z.string().trim().min(1, 'Enter a note before saving').max(2000),
  }),
  z.object({
    action: z.literal('update_delivery'),
    content: z.string().trim().max(1000).nullable(),
  }),
]);

function canViewNotes(role: string | undefined, permissions: string[] | undefined) {
  return (
    role === 'ADMIN' ||
    role === 'SUPER_ADMIN' ||
    permissions?.includes('VIEW_LEADS') ||
    permissions?.includes('VIEW_ORDERS')
  );
}

function canEditNotes(role: string | undefined, permissions: string[] | undefined) {
  return (
    role === 'ADMIN' ||
    role === 'SUPER_ADMIN' ||
    permissions?.includes('EDIT_LEADS') ||
    permissions?.includes('EDIT_ORDERS')
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ leadId: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.tenantId || !session.user.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canViewNotes(session.user.role, session.user.permissions)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { leadId } = await params;
    const scopedPrisma = getScopedPrismaClient(session.user.tenantId);

    const lead = await scopedPrisma.lead.findFirst({
      where: { id: leadId },
      include: {
        order: {
          select: {
            id: true,
            number: true,
            orderCode: true,
            status: true,
            notes: true,
            shippedAt: true,
            trackingNumber: true,
          },
        },
        leadNotes: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            author: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
        },
      },
    });

    if (!lead) {
      return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    }

    const canSeeAllTenantOrders =
      session.user.role === 'ADMIN' ||
      session.user.role === 'SUPER_ADMIN' ||
      (Boolean(lead.order) && session.user.permissions?.includes('VIEW_ORDERS'));

    if (!canSeeAllTenantOrders && lead.userId !== session.user.id) {
      return NextResponse.json({ error: 'You do not have access to this lead' }, { status: 403 });
    }

    const deliveryNote = lead.order?.notes?.trim() || extractDeliveryNote(lead);
    const internalNotes = extractInternalNote(lead);
    const isOrderShipped = Boolean(
      lead.order &&
        (!['PENDING', 'CONFIRMED'].includes(lead.order.status) ||
          lead.order.shippedAt ||
          lead.order.trackingNumber),
    );

    return NextResponse.json({
      leadId: lead.id,
      leadNumber: lead.number,
      leadStatus: lead.status,
      deliveryNote,
      internalNotes,
      isOrderShipped,
      order: lead.order
        ? {
            id: lead.order.id,
            number: lead.order.number,
            orderCode: lead.order.orderCode,
            status: lead.order.status,
          }
        : null,
      history: lead.leadNotes,
    });
  } catch (error) {
    console.error('Error fetching lead notes:', error);
    return NextResponse.json({ error: 'Failed to load notes' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ leadId: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.tenantId || !session.user.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canEditNotes(session.user.role, session.user.permissions)) {
      return NextResponse.json({ error: 'You do not have permission to update notes' }, { status: 403 });
    }

    const { leadId } = await params;
    const payload = noteActionSchema.parse(await request.json());
    const tenantId = session.user.tenantId;
    const scopedPrisma = getScopedPrismaClient(tenantId);

    const lead = await scopedPrisma.lead.findFirst({
      where: { id: leadId },
      include: {
        order: {
          select: {
            id: true,
            status: true,
            notes: true,
            shippedAt: true,
            trackingNumber: true,
          },
        },
      },
    });

    if (!lead) {
      return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    }

    const canEditAcrossTenant =
      session.user.role === 'ADMIN' ||
      session.user.role === 'SUPER_ADMIN' ||
      (Boolean(lead.order) && session.user.permissions?.includes('EDIT_ORDERS'));

    if (!canEditAcrossTenant && lead.userId !== session.user.id) {
      return NextResponse.json({ error: 'You do not have access to this lead' }, { status: 403 });
    }

    if (payload.action === 'add_internal') {
      const result = await prisma.$transaction(async (tx) => {
        const createdNote = await tx.leadNote.create({
          data: {
            tenantId,
            leadId: lead.id,
            authorId: session.user.id,
            type: 'INTERNAL',
            content: payload.content,
          },
          include: {
            author: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
        });

        await tx.lead.update({
          where: { id: lead.id },
          data: { internalNotes: payload.content },
        });

        return createdNote;
      });

      return NextResponse.json(
        {
          note: result,
          internalNotes: payload.content,
          deliveryNote: lead.order?.notes?.trim() || extractDeliveryNote(lead),
        },
        { status: 201 },
      );
    }

    // action === 'update_delivery'
    const isOrderShipped = Boolean(
      lead.order &&
        (!['PENDING', 'CONFIRMED'].includes(lead.order.status) ||
          lead.order.shippedAt ||
          lead.order.trackingNumber),
    );

    if (isOrderShipped) {
      return NextResponse.json(
        {
          error:
            'Delivery/invoice notes cannot be changed after an order has shipped. Add an internal call note instead.',
        },
        { status: 409 },
      );
    }

    const nextDelivery = payload.content?.trim() || null;
    const previousDelivery = (lead.order?.notes?.trim() || extractDeliveryNote(lead)) || null;
    const mergedCsv = mergeCsvDataWithNote(lead.csvData, {}, nextDelivery);

    const createdLog = await prisma.$transaction(async (tx) => {
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          notes: nextDelivery,
          csvData: mergedCsv as Prisma.InputJsonValue,
        },
      });

      if (lead.order) {
        await tx.order.update({
          where: { id: lead.order.id },
          data: { notes: nextDelivery },
        });
      }

      if (nextDelivery !== previousDelivery) {
        return tx.leadNote.create({
          data: {
            tenantId,
            leadId: lead.id,
            authorId: session.user.id,
            type: 'DELIVERY',
            content: nextDelivery
              ? nextDelivery
              : 'Cleared delivery / invoice note',
          },
          include: {
            author: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
        });
      }
      return null;
    });

    return NextResponse.json({
      note: createdLog,
      deliveryNote: nextDelivery ?? '',
      internalNotes: extractInternalNote(lead),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.errors[0]?.message || 'Invalid note payload', details: error.errors },
        { status: 400 },
      );
    }
    console.error('Error saving lead note:', error);
    return NextResponse.json({ error: 'Failed to save note' }, { status: 500 });
  }
}
