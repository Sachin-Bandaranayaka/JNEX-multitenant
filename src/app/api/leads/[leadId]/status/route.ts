import { getScopedPrismaClient } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { z } from 'zod';

// Force dynamic rendering for this route
export const dynamic = 'force-dynamic';

const statusSchema = z.object({
    status: z.enum(['PENDING', 'CONFIRMED', 'NO_ANSWER', 'REJECTED', 'DELETED']),
    note: z.string().trim().max(2000).optional(),
});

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
            return NextResponse.json(
                { error: 'You do not have permission to update leads' },
                { status: 403 }
            );
        }

        // Tenant-scoped client: an ADMIN of one tenant can no longer read or
        // mutate leads belonging to another tenant — the lookup below returns
        // null for any lead outside the caller's tenant.
        const prisma = getScopedPrismaClient(session.user.tenantId);

        const resolvedParams = await params;
        const data = await request.json();
        const validatedData = statusSchema.parse(data);

        // Get the lead and verify it exists
        const lead = await prisma.lead.findFirst({
            where: { id: resolvedParams.leadId },
        });

        if (!lead) {
            return NextResponse.json(
                { error: 'Lead not found' },
                { status: 404 }
            );
        }

        // Check if user has access to this lead
        if (session.user.role !== 'ADMIN' && lead.userId !== session.user.id) {
            return NextResponse.json(
                { error: 'You do not have permission to update this lead' },
                { status: 403 }
            );
        }

        // Update lead status (and increment callAttempts when marking as NO_ANSWER).
        // statusChangedAt is bumped whenever the status actually changes — so that
        // an old NO_ANSWER lead reactivated as PENDING today will appear in today's
        // "Status Changed" filter.
        const statusActuallyChanged = lead.status !== validatedData.status;
        const isClosingLead = ['CONFIRMED', 'REJECTED', 'DELETED'].includes(validatedData.status);
        const outcomeNote = validatedData.note?.trim() || null;

        const updatedLead = await prisma.lead.update({
            where: { id: resolvedParams.leadId },
            data: {
                status: validatedData.status,
                ...(validatedData.status === 'NO_ANSWER' ? { callAttempts: { increment: 1 } } : {}),
                ...(statusActuallyChanged ? { statusChangedAt: new Date() } : {}),
                ...(isClosingLead ? { reminderDate: null, reminderNote: null } : {}),
                ...(outcomeNote ? { internalNotes: outcomeNote } : {}),
            },
            include: {
                product: true,
                assignedTo: true,
                order: true,
            },
        });

        if (outcomeNote && session.user.id) {
            await prisma.leadNote.create({
                data: {
                    tenantId: session.user.tenantId,
                    leadId: lead.id,
                    authorId: session.user.id,
                    type: 'INTERNAL',
                    content: outcomeNote,
                },
            });
        }

        if (isClosingLead) {
            await prisma.leadReminder.updateMany({
                where: { leadId: lead.id, status: 'PENDING' },
                data: {
                    status: 'CANCELLED',
                    completedAt: new Date(),
                    completedById: session.user.id,
                },
            });
        }

        return NextResponse.json(updatedLead);
    } catch (error) {
        console.error('Error updating lead status:', error);
        if (error instanceof z.ZodError) {
            return NextResponse.json(
                { error: 'Invalid status', details: error.errors },
                { status: 400 }
            );
        }
        return NextResponse.json(
            { error: 'Failed to update lead status' },
            { status: 500 }
        );
    }
}
