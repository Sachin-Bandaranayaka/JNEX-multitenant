import { getScopedPrismaClient, prisma as globalPrisma } from '@/lib/prisma';
import { extractDeliveryNote, mergeCsvDataWithNote } from '@/lib/lead-notes';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { z } from 'zod';

const leadUpdateSchema = z.object({
  productCode: z.string(),
  csvData: z.any(),
  internalNote: z.string().trim().max(2000).optional(),
  reminderDate: z.string().nullable().optional(),
  reminderNote: z.string().nullable().optional(),
});
import { Prisma } from '@prisma/client';

// ... (GET and PUT handlers remain the same) ...

// --- FIX: Add a DELETE handler for leads ---
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ leadId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.tenantId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }
    // Check for specific delete permission
    const canDelete = session.user.role === 'ADMIN' || session.user.permissions?.includes('DELETE_LEADS');
    if (!canDelete) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    const resolvedParams = await params;
    const prisma = getScopedPrismaClient(session.user.tenantId);

    // Check if the lead has been converted to an order
    const lead = await prisma.lead.findUnique({
      where: { id: resolvedParams.leadId },
      include: { order: true },
    });

    if (!lead) {
      return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    }

    if (lead.order) {
      return NextResponse.json({ error: 'Cannot delete a lead that has been converted to an order.' }, { status: 400 });
    }

    await prisma.lead.delete({
      where: { id: resolvedParams.leadId },
    });

    // Return a successful response with no content
    return new NextResponse(null, { status: 204 });

  } catch (error) {
    console.error('Error deleting lead:', error);
    return NextResponse.json({ error: 'Failed to delete lead' }, { status: 500 });
  }
}

// SECURED GET HANDLER
export async function GET(
  request: Request,
  { params }: { params: Promise<{ leadId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.tenantId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const resolvedParams = await params;
    // Use the scoped client
    const prisma = getScopedPrismaClient(session.user.tenantId);

    // This query is now secure. It will only find the lead if it belongs to the current tenant.
    const lead = await prisma.lead.findUnique({
      where: { id: resolvedParams.leadId },
      include: {
        product: true,
        assignedTo: { select: { id: true, name: true, email: true } },
        reminders: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            createdBy: { select: { id: true, name: true } },
            completedBy: { select: { id: true, name: true } },
          },
        },
        leadNotes: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            author: { select: { id: true, name: true, email: true, role: true } },
          },
        },
        order: { include: { product: true } }
      }
    });

    if (!lead) {
      return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    }

    // This extra check is still good for TEAM_MEMBER roles
    if (session.user.role !== 'ADMIN' && lead.userId !== session.user.id) {
      return NextResponse.json({ error: 'You do not have permission' }, { status: 403 });
    }

    return NextResponse.json(lead);
  } catch (error) {
    console.error('Error fetching lead:', error);
    return NextResponse.json({ error: 'Failed to fetch lead' }, { status: 500 });
  }
}

// SECURED PUT HANDLER
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ leadId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.tenantId) {
      return new NextResponse('Unauthorized', { status: 401 });
    }
    const canEdit = session.user.role === 'ADMIN'
      || session.user.role === 'SUPER_ADMIN'
      || session.user.permissions?.includes('EDIT_LEADS');
    if (!canEdit) {
      return NextResponse.json({ error: 'You do not have permission to edit leads' }, { status: 403 });
    }
    
    const resolvedParams = await params;
    // Use the scoped client for all operations
    const prisma = getScopedPrismaClient(session.user.tenantId);

    const data = await request.json();
    const validatedData = leadUpdateSchema.parse(data);

    // Securely get the lead to check permissions and status
    const lead = await prisma.lead.findUnique({
      where: { id: resolvedParams.leadId },
    });

    if (!lead) {
      return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    }

    if (session.user.role !== 'ADMIN' && lead.userId !== session.user.id) {
      return NextResponse.json({ error: 'You do not have permission' }, { status: 403 });
    }
    
    if (lead.status !== 'PENDING' && lead.status !== 'NO_ANSWER') {
      return NextResponse.json({ error: 'Only pending or no answer leads can be edited' }, { status: 400 });
    }

    // **THE FIX**: Securely find the product within the tenant's scope
    const product = await prisma.product.findFirst({
      where: { 
        code: validatedData.productCode,
        isActive: true
      },
    });

    if (!product) {
      return NextResponse.json({ error: 'Product not found for this tenant' }, { status: 404 });
    }

    const hasReminderFields =
      Object.prototype.hasOwnProperty.call(data, 'reminderDate') ||
      Object.prototype.hasOwnProperty.call(data, 'reminderNote');

    const nextReminderDate = hasReminderFields
      ? validatedData.reminderDate
        ? new Date(validatedData.reminderDate)
        : null
      : lead.reminderDate;

    if (
      hasReminderFields &&
      nextReminderDate &&
      Number.isNaN(nextReminderDate.getTime())
    ) {
      return NextResponse.json({ error: 'Invalid reminder date' }, { status: 400 });
    }

    const nextReminderNote = hasReminderFields
      ? validatedData.reminderNote?.trim() || null
      : lead.reminderNote;

    const reminderDateChanged =
      hasReminderFields &&
      (lead.reminderDate?.getTime() ?? null) !== (nextReminderDate?.getTime() ?? null);
    const reminderNoteChanged =
      hasReminderFields &&
      (lead.reminderNote ?? null) !== (nextReminderNote ?? null);
    const reminderChanged = reminderDateChanged || reminderNoteChanged;

    if (
      reminderDateChanged &&
      nextReminderDate &&
      nextReminderDate.getTime() <= Date.now()
    ) {
      return NextResponse.json(
        { error: 'Reminder time must be in the future' },
        { status: 400 },
      );
    }

    const incomingCsv =
      validatedData.csvData && typeof validatedData.csvData === 'object'
        ? (validatedData.csvData as Record<string, unknown>)
        : {};
    const hasIncomingDeliveryNote = Object.prototype.hasOwnProperty.call(incomingCsv, 'notes');
    const previousDeliveryNote = extractDeliveryNote(lead) || null;
    const nextDeliveryNote = hasIncomingDeliveryNote
      ? typeof incomingCsv.notes === 'string' && incomingCsv.notes.trim()
        ? incomingCsv.notes.trim()
        : null
      : previousDeliveryNote;
    const mergedCsvData = mergeCsvDataWithNote(lead.csvData, incomingCsv, nextDeliveryNote);
    const newInternalNote = validatedData.internalNote?.trim() || null;

    // Securely update the lead without overwriting existing csvData keys or
    // clobbering reminder timestamps when reminder fields were not edited.
    const updatedLead = await prisma.lead.update({
      where: { id: resolvedParams.leadId },
      data: {
        csvData: mergedCsvData as unknown as Prisma.JsonObject,
        productCode: validatedData.productCode,
        notes: nextDeliveryNote,
        ...(newInternalNote ? { internalNotes: newInternalNote } : {}),
        ...(hasReminderFields
          ? {
              reminderDate: nextReminderDate,
              reminderNote: nextReminderNote,
            }
          : {}),
      },
      include: {
        product: true,
        assignedTo: { select: { id: true, name: true, email: true } },
        reminders: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            createdBy: { select: { id: true, name: true } },
            completedBy: { select: { id: true, name: true } },
          },
        },
        leadNotes: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            author: { select: { id: true, name: true, email: true, role: true } },
          },
        },
        order: { include: { product: true } }
      },
    });

    const notesToLog: Array<{
      tenantId: string;
      leadId: string;
      authorId: string;
      type: 'DELIVERY' | 'INTERNAL';
      content: string;
    }> = [];
    if (hasIncomingDeliveryNote && nextDeliveryNote !== previousDeliveryNote) {
      notesToLog.push({
        tenantId: session.user.tenantId,
        leadId: lead.id,
        authorId: session.user.id,
        type: 'DELIVERY',
        content: nextDeliveryNote || 'Cleared delivery / invoice note',
      });
    }
    if (newInternalNote) {
      notesToLog.push({
        tenantId: session.user.tenantId,
        leadId: lead.id,
        authorId: session.user.id,
        type: 'INTERNAL',
        content: newInternalNote,
      });
    }
    if (notesToLog.length > 0) {
      await globalPrisma.leadNote.createMany({ data: notesToLog });
    }

    // Keep the legacy edit form compatible with the auditable reminder queue.
    // A changed date closes the previous record and creates a new history entry.
    if (reminderChanged) {
      await globalPrisma.$transaction(async (tx) => {
        await tx.leadReminder.updateMany({
          where: {
            tenantId: session.user.tenantId,
            leadId: lead.id,
            status: 'PENDING',
          },
          data: {
            status: 'CANCELLED',
            completedAt: new Date(),
            completedById: session.user.id,
          },
        });
        if (nextReminderDate) {
          await tx.leadReminder.create({
            data: {
              tenantId: session.user.tenantId,
              leadId: lead.id,
              assignedUserId: lead.userId,
              createdById: session.user.id,
              remindAt: nextReminderDate,
              note: nextReminderNote,
            },
          });
        }
      });
    }

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error('Error updating lead:', error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request data', details: error.errors }, { status: 400 });
    }
    return NextResponse.json({ error: 'Failed to update lead' }, { status: 500 });
  }
}
