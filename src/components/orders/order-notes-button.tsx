'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline';
import { LeadNotesModal } from '@/components/leads/lead-notes-modal';

interface OrderNotesButtonProps {
  leadId: string;
  leadNumber: number;
  customerName: string;
  deliveryNote?: string | null;
  internalNote?: string | null;
  canEdit?: boolean;
}

export function OrderNotesButton({
  leadId,
  leadNumber,
  customerName,
  deliveryNote,
  internalNote,
  canEdit = true,
}: OrderNotesButtonProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground shadow-sm transition-colors hover:bg-muted"
      >
        <ChatBubbleLeftRightIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <span>Call Log &amp; Notes</span>
        {Boolean(internalNote?.trim()) && (
          <span className="h-2 w-2 rounded-full bg-indigo-600" aria-hidden="true" />
        )}
      </button>

      <LeadNotesModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        leadId={leadId}
        leadLabel={`Lead #${leadNumber}`}
        customerName={customerName}
        initialDeliveryNote={deliveryNote}
        initialInternalNote={internalNote}
        canEdit={canEdit}
        onSaved={() => {
          router.refresh();
        }}
      />
    </>
  );
}
