// src/components/leads/lead-details-client.tsx

'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { User } from 'next-auth';
import { Product } from '@prisma/client';
import { LeadDetails, type Lead as LeadDetailsType } from './lead-details';
import { LeadEditForm, type Lead } from './lead-edit-form';
import type { LeadWithRelations } from '@/app/(authenticated)/leads/[leadId]/page';
import { LeadData } from '@/types/leads';
import { AssignLeadsDialog } from './assign-leads-dialog';
import { LeadNotesModal } from './lead-notes-modal';
import { LeadReminderModal } from './lead-reminder-modal';
import { extractDeliveryNote, extractInternalNote } from '@/lib/lead-notes';
import { BellAlertIcon, ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline';

interface LeadDetailsClientProps {
    initialLead: LeadWithRelations;
    products: Product[];
    user: User;
}

export function LeadDetailsClient({ initialLead, products, user }: LeadDetailsClientProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [lead, setLead] = useState(initialLead);
    const isEditableStatus = lead.status === 'PENDING' || lead.status === 'NO_ANSWER';
    const [isEditing, setIsEditing] = useState(searchParams.get('edit') === 'true' && isEditableStatus);
    const [isNotesOpen, setIsNotesOpen] = useState(false);
    const [isReminderOpen, setIsReminderOpen] = useState(false);

    // --- PERMISSION CHECK ---
    const canEdit = user.role === 'ADMIN' || user.permissions?.includes('EDIT_LEADS');
    // Handing the lead to someone else is the admin's call alone.
    const canAssign = user.role === 'ADMIN';
    const [isAssigning, setIsAssigning] = useState(false);
    const activeReminder = lead.reminders?.find((r) => r.status === 'PENDING') ?? null;

    const handleSuccess = async () => {
        // Fetch updated lead data
        try {
            const response = await fetch(`/api/leads/${lead.id}`);
            if (response.ok) {
                const updatedLead = await response.json();
                setLead(updatedLead);
            }
        } catch (error) {
            console.error('Failed to refresh lead data:', error);
        }
        setIsEditing(false);
        // Refresh server components to ensure everything is in sync
        router.refresh();
    };

    return (
        <div className="max-w-5xl mx-auto space-y-8 p-4 sm:p-6 lg:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">
                        {isEditing ? 'Edit Lead' : 'Lead Details'}
                    </h1>
                    <p className="mt-2 text-sm text-muted-foreground">
                        {isEditing ? 'Update the lead information below.' : `Viewing details for ${(lead.csvData as unknown as LeadData).name}`}
                    </p>
                </div>
                {/* --- PERMISSION-BASED UI --- */}
                <div className="flex flex-wrap items-center gap-2.5">
                    {!isEditing && (
                        <button
                            type="button"
                            onClick={() => setIsNotesOpen(true)}
                            className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted"
                        >
                            <ChatBubbleLeftRightIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                            Notes &amp; Log
                            {(lead.leadNotes?.length ?? 0) > 0 && (
                                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                                    {lead.leadNotes.length}
                                </span>
                            )}
                        </button>
                    )}
                    {canEdit && !isEditing && isEditableStatus && (
                        <button
                            type="button"
                            onClick={() => setIsReminderOpen(true)}
                            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-medium text-blue-800 shadow-sm transition-colors hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200"
                        >
                            <BellAlertIcon className="h-4 w-4" />
                            {activeReminder ? 'Reschedule Follow-up' : 'Schedule Follow-up'}
                        </button>
                    )}
                    {canAssign && !isEditing && lead.status !== 'DELETED' && (
                        <button
                            onClick={() => setIsAssigning(true)}
                            className="inline-flex items-center justify-center rounded-xl border border-border bg-background px-5 py-2.5 text-sm font-medium text-foreground shadow-sm hover:bg-muted transition-colors"
                        >
                            Assign
                        </button>
                    )}
                    {canEdit && !isEditing && isEditableStatus && (
                        <button
                            onClick={() => setIsEditing(true)}
                            className="inline-flex items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 transition-colors"
                        >
                            Edit Lead
                        </button>
                    )}
                </div>
            </div>

            <div className={isEditing ? "rounded-xl border border-border bg-card shadow-sm p-6 sm:p-8" : ""}>
                {isEditing ? (
                    <LeadEditForm
                        lead={lead as unknown as Lead}
                        products={products}
                        onSuccess={handleSuccess}
                        onCancel={() => setIsEditing(false)}
                    />
                ) : (
                    <LeadDetails
                        lead={lead as unknown as LeadDetailsType}
                        canEdit={canEdit}
                        onRefresh={handleSuccess}
                        onOpenNotes={() => setIsNotesOpen(true)}
                        onOpenReminder={() => setIsReminderOpen(true)}
                    />
                )}
            </div>

            {isAssigning && (
                <AssignLeadsDialog
                    leadIds={[lead.id]}
                    onClose={() => setIsAssigning(false)}
                    onAssigned={handleSuccess}
                />
            )}

            <LeadNotesModal
                isOpen={isNotesOpen}
                onClose={() => setIsNotesOpen(false)}
                leadId={lead.id}
                leadLabel={`Lead #${lead.number}`}
                customerName={(lead.csvData as unknown as LeadData).name}
                initialDeliveryNote={extractDeliveryNote(lead)}
                initialInternalNote={extractInternalNote(lead)}
                canEdit={canEdit}
                onSaved={() => {
                    void handleSuccess();
                }}
            />

            {isEditableStatus && (
                <LeadReminderModal
                    isOpen={isReminderOpen}
                    onClose={() => setIsReminderOpen(false)}
                    leadId={lead.id}
                    leadLabel={`Lead #${lead.number}`}
                    existingReminder={activeReminder}
                    onSaved={() => {
                        void handleSuccess();
                    }}
                    onCancelled={() => {
                        void handleSuccess();
                    }}
                />
            )}
        </div>
    );
}