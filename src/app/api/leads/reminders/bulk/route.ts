import { authOptions } from '@/lib/auth';
import { getScopedPrismaClient, prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const bulkReminderSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('schedule'),
    leadIds: z.array(z.string().uuid()).min(1, 'Select at least one lead').max(200),
    remindAt: z.string().datetime(),
    note: z.string().trim().max(1000).nullable().optional(),
  }),
  z.object({
    action: z.literal('complete'),
    reminderIds: z.array(z.string()).min(1, 'Select at least one reminder').max(200),
  }),
  z.object({
    action: z.literal('cancel'),
    reminderIds: z.array(z.string()).min(1, 'Select at least one reminder').max(200),
  }),
]);

function canEditLeads(role: string | undefined, permissions: string[] | undefined) {
  return role === 'ADMIN' || role === 'SUPER_ADMIN' || permissions?.includes('EDIT_LEADS');
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.tenantId || !session.user.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canEditLeads(session.user.role, session.user.permissions)) {
      return NextResponse.json(
        { error: 'You do not have permission to update reminders' },
        { status: 403 },
      );
    }

    const payload = bulkReminderSchema.parse(await request.json());
    const tenantId = session.user.tenantId;
    const scopedPrisma = getScopedPrismaClient(tenantId);

    if (payload.action === 'schedule') {
      const remindAt = new Date(payload.remindAt);
      if (remindAt.getTime() <= Date.now()) {
        return NextResponse.json(
          { error: 'Reminder time must be in the future' },
          { status: 400 },
        );
      }

      const uniqueLeadIds = [...new Set(payload.leadIds)];
      const eligibleLeads = await scopedPrisma.lead.findMany({
        where: {
          id: { in: uniqueLeadIds },
          status: { in: ['PENDING', 'NO_ANSWER'] },
          ...(session.user.role === 'TEAM_MEMBER' ? { userId: session.user.id } : {}),
        },
        select: { id: true, userId: true },
      });

      if (eligibleLeads.length === 0) {
        return NextResponse.json(
          { error: 'None of the selected leads are open leads eligible for reminders.' },
          { status: 400 },
        );
      }

      const eligibleIds = eligibleLeads.map((lead) => lead.id);
      const note = payload.note || null;
      const now = new Date();

      await prisma.$transaction(async (tx) => {
        await tx.leadReminder.updateMany({
          where: {
            tenantId,
            leadId: { in: eligibleIds },
            status: 'PENDING',
          },
          data: {
            status: 'CANCELLED',
            completedAt: now,
            completedById: session.user.id,
          },
        });

        await tx.leadReminder.createMany({
          data: eligibleLeads.map((lead) => ({
            tenantId,
            leadId: lead.id,
            assignedUserId: lead.userId,
            createdById: session.user.id,
            remindAt,
            note,
          })),
        });

        await tx.lead.updateMany({
          where: { id: { in: eligibleIds }, tenantId },
          data: {
            reminderDate: remindAt,
            reminderNote: note,
          },
        });
      });

      return NextResponse.json({
        scheduled: eligibleLeads.length,
        skipped: uniqueLeadIds.length - eligibleLeads.length,
        remindAt: remindAt.toISOString(),
        note,
      });
    }

    // Bulk complete or cancel by reminderIds
    const uniqueReminderIds = [...new Set(payload.reminderIds)];
    const reminders = await scopedPrisma.leadReminder.findMany({
      where: {
        id: { in: uniqueReminderIds },
        status: 'PENDING',
        ...(session.user.role === 'TEAM_MEMBER'
          ? { lead: { userId: session.user.id } }
          : {}),
      },
      select: { id: true, leadId: true },
    });

    if (reminders.length === 0) {
      return NextResponse.json(
        { error: 'No active reminders matched your selection.' },
        { status: 404 },
      );
    }

    const matchedReminderIds = reminders.map((item) => item.id);
    const matchedLeadIds = [...new Set(reminders.map((item) => item.leadId))];
    const nextStatus = payload.action === 'complete' ? 'COMPLETED' : 'CANCELLED';

    await prisma.$transaction(async (tx) => {
      await tx.leadReminder.updateMany({
        where: { id: { in: matchedReminderIds }, tenantId, status: 'PENDING' },
        data: {
          status: nextStatus,
          completedAt: new Date(),
          completedById: session.user.id,
        },
      });

      await tx.lead.updateMany({
        where: { id: { in: matchedLeadIds }, tenantId },
        data: {
          reminderDate: null,
          reminderNote: null,
        },
      });
    });

    return NextResponse.json({
      updated: matchedReminderIds.length,
      status: nextStatus,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.errors[0]?.message || 'Invalid bulk reminder payload', details: error.errors },
        { status: 400 },
      );
    }
    console.error('Error processing bulk reminders:', error);
    return NextResponse.json({ error: 'Failed to update reminders' }, { status: 500 });
  }
}
