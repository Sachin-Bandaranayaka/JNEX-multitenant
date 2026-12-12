'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, formatDistanceToNow, isToday } from 'date-fns';
import {
  ArrowPathIcon,
  BellAlertIcon,
  ChatBubbleLeftIcon,
  ChatBubbleLeftRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  NoSymbolIcon,
  PhoneIcon,
  ShoppingCartIcon,
  TrashIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import { toast } from 'sonner';
import { extractDeliveryNote, extractInternalNote } from '@/lib/lead-notes';
import { LeadNotesModal } from '@/components/leads/lead-notes-modal';
import {
  EditableLeadReminder,
  LeadReminderModal,
} from '@/components/leads/lead-reminder-modal';

interface LeadCsvData {
  name?: string;
  phone?: string;
  secondPhone?: string;
  address?: string;
  city?: string;
  notes?: string;
}

export interface RemindLeadReminder {
  id: string;
  remindAt: string | Date;
  note: string | null;
  status: string;
  completedAt?: string | Date | null;
  completedBy?: { id: string; name: string | null } | null;
  lead: {
    id: string;
    number: number;
    status?: string;
    userId?: string | null;
    callAttempts?: number;
    notes?: string | null;
    internalNotes?: string | null;
    createdAt: string | Date;
    csvData: unknown;
    product: {
      name: string;
      code: string;
    };
    assignedTo: {
      id?: string;
      name: string | null;
    } | null;
    _count?: {
      leadNotes: number;
    };
  };
}

export type QueueFilter = 'due' | 'today' | 'upcoming' | 'all' | 'completed';

const QUEUE_TABS: Array<{ id: QueueFilter; label: string }> = [
  { id: 'due', label: 'Due now' },
  { id: 'today', label: 'Later today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'all', label: 'All active' },
  { id: 'completed', label: 'Completed' },
];

function getCsvData(value: unknown): LeadCsvData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as LeadCsvData;
}

function cleanPhone(value?: string) {
  return value?.replace(/[^0-9+]/g, '') ?? '';
}

function whatsappPhone(value?: string) {
  const cleaned = cleanPhone(value);
  return cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
}

function isDue(reminder: RemindLeadReminder, now = new Date()) {
  return new Date(reminder.remindAt).getTime() <= now.getTime();
}

function isUpcoming(reminder: RemindLeadReminder, now = new Date()) {
  const remindAt = new Date(reminder.remindAt);
  return remindAt.getTime() > now.getTime() && !isToday(remindAt);
}

function getTiming(reminder: RemindLeadReminder, now = new Date()) {
  const remindAt = new Date(reminder.remindAt);

  if (reminder.status === 'COMPLETED') {
    return {
      label: 'Completed',
      relative: reminder.completedAt
        ? formatDistanceToNow(new Date(reminder.completedAt), { addSuffix: true })
        : '',
      edge: 'border-l-emerald-500',
      badge:
        'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200',
    };
  }

  if (remindAt.getTime() <= now.getTime()) {
    return {
      label: isToday(remindAt) ? 'Due now' : 'Overdue',
      relative: formatDistanceToNow(remindAt, { addSuffix: true }),
      edge: 'border-l-red-500',
      badge:
        'border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200',
    };
  }

  if (isToday(remindAt)) {
    return {
      label: 'Today',
      relative: formatDistanceToNow(remindAt, { addSuffix: true }),
      edge: 'border-l-amber-500',
      badge:
        'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200',
    };
  }

  return {
    label: 'Upcoming',
    relative: formatDistanceToNow(remindAt, { addSuffix: true }),
    edge: 'border-l-blue-500',
    badge:
      'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-200',
  };
}

function laterToday() {
  const now = new Date();
  const date = new Date(now);
  date.setHours(17, 0, 0, 0);

  if (date.getTime() <= now.getTime()) {
    date.setTime(now.getTime() + 2 * 60 * 60 * 1000);
    date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  }

  return date.getDate() === now.getDate() ? date : null;
}

function tomorrowMorning() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date;
}

async function readError(response: Response, fallback: string) {
  try {
    const body = await response.json();
    return typeof body?.error === 'string' ? body.error : fallback;
  } catch {
    return fallback;
  }
}

function ContactValue({ phone }: { phone?: string }) {
  const cleaned = cleanPhone(phone);
  if (!phone || !cleaned) return <span className="text-slate-400">—</span>;

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <a
        href={`tel:${cleaned}`}
        className="shrink-0 rounded p-0.5 text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-blue-400 dark:hover:bg-blue-950/50"
        aria-label={`Call ${phone}`}
        title={`Call ${phone}`}
      >
        <PhoneIcon className="h-3.5 w-3.5" />
      </a>
      <a
        href={`https://wa.me/${whatsappPhone(phone)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 rounded p-0.5 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
        aria-label={`Message ${phone} on WhatsApp`}
        title={`WhatsApp ${phone}`}
      >
        <ChatBubbleLeftIcon className="h-3.5 w-3.5" />
      </a>
      <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200" title={phone}>
        {phone}
      </span>
    </span>
  );
}

function LeadStatusBadge({ status, attempts }: { status?: string; attempts?: number }) {
  const isNoAns = status === 'NO_ANSWER';
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {status && (
        <span
          className={`inline-block rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
            isNoAns
              ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
              : status === 'CONFIRMED'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : status === 'REJECTED'
                  ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                  : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          {status.replace('_', ' ')}
        </span>
      )}
      {(attempts ?? 0) > 0 && (
        <span className="inline-block rounded bg-slate-200/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {attempts}×
        </span>
      )}
    </div>
  );
}

function CardField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white/80 p-2 dark:border-slate-700 dark:bg-slate-900/50">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </dt>
      <dd className="mt-1 min-w-0 text-xs font-medium text-slate-800 dark:text-slate-100">
        {children}
      </dd>
    </div>
  );
}

interface RemindLeadsClientProps {
  reminders?: RemindLeadReminder[];
  completedReminders?: RemindLeadReminder[];
  staffList?: Array<{ id: string; name: string | null }>;
  initialTab?: QueueFilter;
  isAdmin?: boolean;
  canEdit?: boolean;
  canCreateOrder?: boolean;
  /** Kept during the server-page migration from the former lead-shaped query. */
  leads?: RemindLeadReminder[];
}

export function RemindLeadsClient({
  reminders,
  completedReminders = [],
  staffList = [],
  initialTab = 'due',
  isAdmin = false,
  canEdit = true,
  canCreateOrder = true,
  leads,
}: RemindLeadsClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<RemindLeadReminder[]>(reminders ?? leads ?? []);
  const [completedItems, setCompletedItems] = useState<RemindLeadReminder[]>(completedReminders);
  const [activeFilter, setActiveFilter] = useState<QueueFilter>(initialTab);
  const [search, setSearch] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedReminderIds, setSelectedReminderIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isBulkPending, setIsBulkPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingReminder, setEditingReminder] = useState<RemindLeadReminder | null>(null);
  const [bulkRescheduleLeadIds, setBulkRescheduleLeadIds] = useState<string[] | null>(null);
  const [notesReminder, setNotesReminder] = useState<RemindLeadReminder | null>(null);
  const [noAnswerPrompt, setNoAnswerPrompt] = useState<RemindLeadReminder | null>(null);
  const [snoozePreview, setSnoozePreview] = useState<{
    reminder: RemindLeadReminder;
    nextTime: Date;
  } | null>(null);
  const snoozeDialogRef = useRef<HTMLElement>(null);
  const pendingIdRef = useRef<string | null>(null);

  pendingIdRef.current = pendingId;

  useEffect(() => {
    setItems(reminders ?? leads ?? []);
  }, [reminders, leads]);

  useEffect(() => {
    setCompletedItems(completedReminders);
  }, [completedReminders]);

  useEffect(() => {
    setPage(1);
    setSelectedReminderIds([]);
  }, [activeFilter, search, productFilter, staffFilter, fromDate, toDate]);

  useEffect(() => {
    if (!snoozePreview) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => {
      snoozeDialogRef.current?.querySelector<HTMLElement>('[data-snooze-autofocus]')?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pendingIdRef.current) {
        event.preventDefault();
        setSnoozePreview(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [snoozePreview]);

  const now = new Date();
  const counts: Record<QueueFilter, number> = {
    due: items.filter((item) => isDue(item, now)).length,
    today: items.filter((item) => {
      const remindAt = new Date(item.remindAt);
      return remindAt.getTime() > now.getTime() && isToday(remindAt);
    }).length,
    upcoming: items.filter((item) => isUpcoming(item, now)).length,
    all: items.length,
    completed: completedItems.length,
  };

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    const source = activeFilter === 'completed' ? completedItems : items;

    return source
      .filter((item) => {
        if (activeFilter === 'completed') return true;
        if (activeFilter === 'due') return isDue(item);
        if (activeFilter === 'today') {
          const remindAt = new Date(item.remindAt);
          return remindAt.getTime() > Date.now() && isToday(remindAt);
        }
        if (activeFilter === 'upcoming') return isUpcoming(item);
        return true;
      })
      .filter((item) => {
        if (productFilter && item.lead.product.code !== productFilter) return false;
        if (staffFilter === '__UNASSIGNED__' && item.lead.userId) return false;
        if (
          staffFilter &&
          staffFilter !== '__UNASSIGNED__' &&
          item.lead.userId !== staffFilter &&
          item.lead.assignedTo?.id !== staffFilter
        ) {
          return false;
        }
        const time = new Date(item.remindAt).getTime();
        if (fromDate && time < new Date(`${fromDate}T00:00:00+05:30`).getTime()) return false;
        if (toDate && time >= new Date(`${toDate}T00:00:00+05:30`).getTime() + 86400000) return false;
        if (!query) return true;
        const csv = getCsvData(item.lead.csvData);
        return [
          item.lead.number,
          csv.name,
          csv.phone,
          csv.secondPhone,
          csv.address,
          csv.city,
          item.lead.product.name,
          item.lead.product.code,
          item.lead.assignedTo?.name,
          item.note,
          extractDeliveryNote(item.lead),
          extractInternalNote(item.lead),
        ].some((value) => String(value ?? '').toLowerCase().includes(query));
      })
      .sort((a, b) =>
        activeFilter === 'completed'
          ? new Date(b.completedAt ?? b.remindAt).getTime() -
            new Date(a.completedAt ?? a.remindAt).getTime()
          : new Date(a.remindAt).getTime() - new Date(b.remindAt).getTime(),
      );
  }, [activeFilter, items, completedItems, search, productFilter, staffFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const displayedItems = useMemo(
    () => filteredItems.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filteredItems, currentPage, pageSize],
  );

  const isCompletedTab = activeFilter === 'completed';
  const allDisplayedSelected =
    !isCompletedTab &&
    displayedItems.length > 0 &&
    displayedItems.every((item) => selectedReminderIds.includes(item.id));

  const toggleSelectAll = () => {
    const pageIds = displayedItems.map((item) => item.id);
    setSelectedReminderIds((current) =>
      allDisplayedSelected
        ? current.filter((id) => !pageIds.includes(id))
        : [...new Set([...current, ...pageIds])],
    );
  };

  const toggleSelectOne = (id: string) => {
    setSelectedReminderIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const completeReminder = async (
    reminder: RemindLeadReminder,
    options?: { outcomeStatus?: 'NO_ANSWER' | 'REJECTED'; outcomeNote?: string },
  ) => {
    setPendingId(reminder.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/lead-reminders/${reminder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'complete',
          ...(options?.outcomeStatus ? { outcomeStatus: options.outcomeStatus } : {}),
          ...(options?.outcomeNote ? { outcomeNote: options.outcomeNote } : {}),
        }),
      });
      if (!response.ok) throw new Error(await readError(response, 'Could not complete this reminder.'));

      setItems((current) => current.filter((item) => item.id !== reminder.id));
      setCompletedItems((current) => [
        {
          ...reminder,
          status: 'COMPLETED',
          completedAt: new Date().toISOString(),
          lead: {
            ...reminder.lead,
            status: options?.outcomeStatus ?? reminder.lead.status,
            callAttempts:
              options?.outcomeStatus === 'NO_ANSWER'
                ? (reminder.lead.callAttempts ?? 0) + 1
                : reminder.lead.callAttempts,
            internalNotes: options?.outcomeNote ?? reminder.lead.internalNotes,
          },
        },
        ...current,
      ]);
      setSelectedReminderIds((current) => current.filter((id) => id !== reminder.id));

      toast.success(
        options?.outcomeStatus === 'REJECTED'
          ? `Lead #${reminder.lead.number} rejected and reminder closed.`
          : options?.outcomeStatus === 'NO_ANSWER'
            ? `Lead #${reminder.lead.number} marked no answer.`
            : `Lead #${reminder.lead.number} follow-up completed.`,
      );
      router.refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not complete this reminder.');
    } finally {
      setPendingId(null);
    }
  };

  const handleNoAnswerAndSnooze = async (reminder: RemindLeadReminder, nextTime: Date) => {
    setPendingId(reminder.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/lead-reminders/${reminder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reschedule',
          remindAt: nextTime.toISOString(),
          note: reminder.note,
          outcomeStatus: 'NO_ANSWER',
          outcomeNote: `Callback attempt — no answer (rescheduled for ${format(nextTime, 'MMM d, h:mm a')})`,
        }),
      });
      if (!response.ok) throw new Error(await readError(response, 'Could not update callback.'));

      const updated = (await response.json()) as EditableLeadReminder;
      setItems((current) =>
        current.map((item) =>
          item.id === reminder.id
            ? {
                ...item,
                id: updated.id,
                remindAt: updated.remindAt,
                note: updated.note,
                lead: {
                  ...item.lead,
                  status: 'NO_ANSWER',
                  callAttempts: (item.lead.callAttempts ?? 0) + 1,
                },
              }
            : item,
        ),
      );
      setNoAnswerPrompt(null);
      toast.success(`Marked No Answer & rescheduled for ${format(nextTime, 'MMM d, h:mm a')}.`);
      router.refresh();
    } catch (caught) {
      setNoAnswerPrompt(null);
      setActionError(caught instanceof Error ? caught.message : 'Could not update callback.');
    } finally {
      setPendingId(null);
    }
  };

  const handleBulkAction = async (action: 'complete' | 'cancel') => {
    if (selectedReminderIds.length === 0 || isBulkPending) return;
    setIsBulkPending(true);
    setActionError(null);
    try {
      const response = await fetch('/api/leads/reminders/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          reminderIds: selectedReminderIds,
        }),
      });
      if (!response.ok) throw new Error(await readError(response, 'Bulk update failed.'));
      const result = await response.json();
      setItems((current) => current.filter((item) => !selectedReminderIds.includes(item.id)));
      setSelectedReminderIds([]);
      toast.success(
        `${result.updated} reminder${result.updated === 1 ? '' : 's'} ${
          action === 'complete' ? 'completed' : 'removed'
        }.`,
      );
      router.refresh();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : 'Bulk update failed.');
    } finally {
      setIsBulkPending(false);
    }
  };

  const prepareSnooze = (reminder: RemindLeadReminder, value: string) => {
    setActionError(null);
    if (value === 'custom') {
      setEditingReminder(reminder);
      return;
    }

    let nextTime: Date;
    if (value === '30m') nextTime = new Date(Date.now() + 30 * 60 * 1000);
    else if (value === '2h') nextTime = new Date(Date.now() + 2 * 60 * 60 * 1000);
    else if (value === 'today') {
      const sameDayTime = laterToday();
      if (!sameDayTime) {
        setActionError('“Later today” is no longer available. Choose tomorrow or a custom time.');
        return;
      }
      nextTime = sameDayTime;
    } else nextTime = tomorrowMorning();

    setSnoozePreview({ reminder, nextTime });
  };

  const snoozeReminder = async (reminder: RemindLeadReminder, nextTime: Date) => {
    setPendingId(reminder.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/lead-reminders/${reminder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reschedule',
          remindAt: nextTime.toISOString(),
          note: reminder.note,
        }),
      });
      if (!response.ok) throw new Error(await readError(response, 'Could not snooze this reminder.'));

      const updated = (await response.json()) as EditableLeadReminder;
      setItems((current) =>
        current.map((item) =>
          item.id === reminder.id
            ? {
                ...item,
                id: updated.id,
                remindAt: updated.remindAt,
                note: updated.note,
                status: updated.status ?? item.status,
              }
            : item,
        ),
      );
      toast.success(`Reminder snoozed until ${format(nextTime, 'MMM d, h:mm a')}.`);
      setSnoozePreview(null);
      router.refresh();
    } catch (error) {
      setSnoozePreview(null);
      setActionError(error instanceof Error ? error.message : 'Could not snooze this reminder.');
    } finally {
      setPendingId(null);
    }
  };

  const renderNotesCell = (reminder: RemindLeadReminder) => {
    const internalNote = extractInternalNote(reminder.lead);
    const deliveryNote = extractDeliveryNote(reminder.lead);
    const noteCount = reminder.lead._count?.leadNotes ?? 0;

    return (
      <div className="space-y-1">
        {reminder.note ? (
          <p className="line-clamp-2 text-[11px] font-medium text-slate-800 dark:text-slate-100" title={reminder.note}>
            {reminder.note}
          </p>
        ) : (
          <span className="text-[11px] text-slate-400">No callback note</span>
        )}
        <div className="flex flex-wrap items-center gap-1">
          {internalNote && (
            <span
              title={`Internal note: ${internalNote}`}
              className="inline-block max-w-[160px] truncate rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
            >
              Staff: {internalNote}
            </span>
          )}
          {deliveryNote && (
            <span
              title={`Invoice note: ${deliveryNote}`}
              className="inline-block max-w-[150px] truncate rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
            >
              Inv: {deliveryNote}
            </span>
          )}
          <button
            type="button"
            onClick={() => setNotesReminder(reminder)}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ChatBubbleLeftRightIcon className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
            {noteCount > 0 ? `Log (${noteCount})` : 'Notes'}
          </button>
        </div>
      </div>
    );
  };

  const renderActions = (reminder: RemindLeadReminder, compact = false) => {
    const csv = getCsvData(reminder.lead.csvData);
    const primaryPhone = cleanPhone(csv.phone);
    const isPending = pendingId === reminder.id;
    const sameDaySnooze = laterToday();
    const btnBase = `inline-flex h-7 items-center justify-center gap-1 rounded border text-[11px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-wait disabled:opacity-50 ${
      compact ? 'px-1.5' : 'px-2.5'
    }`;

    if (reminder.status === 'COMPLETED') {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href={`/leads/${reminder.lead.id}`}
            className={`${btnBase} border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200`}
          >
            Open lead
          </Link>
          <button
            type="button"
            onClick={() => setNotesReminder(reminder)}
            className={`${btnBase} border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200`}
          >
            <ChatBubbleLeftRightIcon className="h-3.5 w-3.5" />
            Notes
          </button>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-1">
        {!compact && primaryPhone && (
          <>
            <a
              href={`tel:${primaryPhone}`}
              title="Call customer"
              className={`${btnBase} border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200`}
            >
              <PhoneIcon className="h-3.5 w-3.5 text-blue-600" /> Call
            </a>
            <a
              href={`https://wa.me/${whatsappPhone(csv.phone)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="WhatsApp customer"
              className={`${btnBase} border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300`}
            >
              <ChatBubbleLeftIcon className="h-3.5 w-3.5" /> WhatsApp
            </a>
          </>
        )}

        {/* Direct Outcome 1: Confirm Order */}
        {canCreateOrder && (
          <Link
            href={`/leads/new?leadId=${reminder.lead.id}&returnTo=${encodeURIComponent('/leads/remind-leads')}`}
            title="Confirm Order"
            className={`${btnBase} border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
          >
            <ShoppingCartIcon className="h-3.5 w-3.5" />
            <span>Order</span>
          </Link>
        )}

        {/* Direct Outcome 2: No Answer */}
        {canEdit && (
          <button
            type="button"
            disabled={isPending}
            onClick={() => setNoAnswerPrompt(reminder)}
            title="Customer did not answer — log attempt & reschedule or close"
            className={`${btnBase} border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200`}
          >
            <NoSymbolIcon className="h-3.5 w-3.5" />
            <span>No Ans</span>
          </button>
        )}

        {/* Direct Outcome 3: Reject */}
        {canEdit && (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              if (window.confirm(`Reject Lead #${reminder.lead.number} and close this reminder?`)) {
                void completeReminder(reminder, {
                  outcomeStatus: 'REJECTED',
                  outcomeNote: 'Rejected during scheduled callback',
                });
              }
            }}
            title="Reject lead"
            className={`${btnBase} border-red-200 bg-white text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-300`}
          >
            <XCircleIcon className="h-3.5 w-3.5" />
            {!compact && <span>Reject</span>}
          </button>
        )}

        {/* Mark Done */}
        {canEdit && (
          <button
            type="button"
            onClick={() => void completeReminder(reminder)}
            disabled={isPending}
            title="Mark callback completed"
            className={`${btnBase} border-slate-300 bg-slate-800 text-white hover:bg-slate-900 dark:border-slate-600 dark:bg-slate-700 dark:hover:bg-slate-600`}
          >
            <CheckIcon className="h-3.5 w-3.5" />
            <span>{isPending ? '…' : 'Done'}</span>
          </button>
        )}

        {/* Snooze & Reschedule */}
        {canEdit && (
          <>
            <label className="sr-only" htmlFor={`snooze-${reminder.id}`}>
              Snooze reminder
            </label>
            <select
              id={`snooze-${reminder.id}`}
              defaultValue=""
              disabled={isPending}
              onChange={(event) => {
                const value = event.target.value;
                event.target.value = '';
                if (value) prepareSnooze(reminder, value);
              }}
              title="Snooze callback"
              className="h-7 rounded border-slate-300 bg-white py-0 pl-2 pr-6 text-[11px] font-semibold text-slate-700 focus:border-blue-500 focus:ring-blue-500 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="" disabled>
                Snooze…
              </option>
              <option value="30m">+30 min</option>
              <option value="2h">+2 hours</option>
              <option value="today" disabled={!sameDaySnooze}>
                {sameDaySnooze ? `Today · ${format(sameDaySnooze, 'h:mm a')}` : 'Today N/A'}
              </option>
              <option value="tomorrow">Tomorrow · 9 AM</option>
              <option value="custom">Pick time…</option>
            </select>
            <button
              type="button"
              onClick={() => setEditingReminder(reminder)}
              disabled={isPending}
              title="Reschedule or remove reminder"
              aria-label={`Reschedule reminder for lead ${reminder.lead.number}`}
              className={`${btnBase} border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300`}
            >
              <ArrowPathIcon className="h-3.5 w-3.5" />
              {!compact && <span>Reschedule</span>}
            </button>
          </>
        )}
      </div>
    );
  };

  const selectedTabLabel =
    QUEUE_TABS.find((tab) => tab.id === activeFilter)?.label ?? 'reminders';
  const allProducts = useMemo(
    () => [
      ...new Map(
        [...items, ...completedItems].map((item) => [
          item.lead.product.code,
          item.lead.product.name,
        ]),
      ).entries(),
    ],
    [items, completedItems],
  );

  const selectedLeadIdsForBulk = useMemo(
    () => [
      ...new Set(
        items
          .filter((item) => selectedReminderIds.includes(item.id))
          .map((item) => item.lead.id),
      ),
    ],
    [items, selectedReminderIds],
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Callback &amp; Reminder Queue
            </h1>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-bold ${
                counts.due > 0
                  ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200'
                  : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <BellAlertIcon className="h-3.5 w-3.5" />
              {counts.due} due now
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Dial scheduled callbacks, inspect call notes, and record orders or outcomes directly in place.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-medium text-slate-500 dark:text-slate-400">
          <span>
            {counts.all} active · {counts.completed} completed
          </span>
        </div>
      </header>

      {/* Queue Controls & Filters */}
      <section
        aria-label="Reminder queue controls"
        className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex w-full overflow-x-auto border-b border-slate-200 dark:border-slate-800 lg:border-b-0" role="tablist" aria-label="Reminder queue">
              {QUEUE_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === tab.id}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`shrink-0 border-b-2 px-3 py-2 text-xs font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500 ${
                    activeFilter === tab.id
                      ? 'border-blue-600 bg-blue-50/80 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200'
                      : 'border-transparent text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                      tab.id === 'due' && counts.due > 0
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                </button>
              ))}
            </div>

            <label className="relative block w-full shrink-0 lg:w-80">
              <span className="sr-only">Search reminders</span>
              <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search customer, phone, lead #, or note…"
                className="h-9 w-full rounded-md border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Product
              <select
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="mt-1 block h-8 rounded-md border-slate-300 bg-white text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">All products</option>
                {allProducts.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} · {name}
                  </option>
                ))}
              </select>
            </label>

            {isAdmin && (
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Staff
                <select
                  value={staffFilter}
                  onChange={(e) => setStaffFilter(e.target.value)}
                  className="mt-1 block h-8 rounded-md border-slate-300 bg-white text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">All staff</option>
                  <option value="__UNASSIGNED__">Unassigned</option>
                  {staffList.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name || 'Unnamed staff'}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              From date
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-1 block h-8 rounded-md border-slate-300 bg-white text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              To date
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-1 block h-8 rounded-md border-slate-300 bg-white text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>

            {(search || productFilter || staffFilter || fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setProductFilter('');
                  setStaffFilter('');
                  setFromDate('');
                  setToDate('');
                }}
                className="h-8 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Reset filters
              </button>
            )}

            <div className="ml-auto flex items-center gap-2 text-xs text-slate-500">
              <span>Rows:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Rows per page"
                className="h-8 rounded-md border-slate-300 bg-white py-0 pl-2 pr-7 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Bulk Action Bar */}
      {!isCompletedTab && canEdit && selectedReminderIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/90 px-4 py-2.5 text-xs shadow-sm dark:border-blue-900/60 dark:bg-blue-950/40">
          <span className="font-bold text-blue-900 dark:text-blue-200">
            {selectedReminderIds.length} callback{selectedReminderIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => setBulkRescheduleLeadIds(selectedLeadIdsForBulk)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <ClockIcon className="h-3.5 w-3.5" />
              Reschedule Selected
            </button>
            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => void handleBulkAction('complete')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckIcon className="h-3.5 w-3.5" />
              Mark Done
            </button>
            <button
              type="button"
              disabled={isBulkPending}
              onClick={() => {
                if (window.confirm(`Remove ${selectedReminderIds.length} reminder(s)?`)) {
                  void handleBulkAction('cancel');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-300"
            >
              <TrashIcon className="h-3.5 w-3.5" />
              Remove
            </button>
            <button
              type="button"
              onClick={() => setSelectedReminderIds([])}
              className="px-2 py-1 text-slate-600 hover:underline dark:text-slate-300"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 border-l-4 border-red-500 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Queue Table & Responsive Cards */}
      <section
        aria-live="polite"
        className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="hidden xl:block">
          <table className="w-full table-fixed border-collapse text-left text-[11px] leading-[1.35] text-slate-800 dark:text-slate-100">
            <thead>
              <tr className="bg-slate-100/90 dark:bg-slate-800">
                {!isCompletedTab && canEdit && (
                  <th className="w-[3%] border-b border-r border-slate-200 px-1.5 py-2 text-center dark:border-slate-700">
                    <input
                      type="checkbox"
                      checked={allDisplayedSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all reminders on page"
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </th>
                )}
                <th className="w-[6%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Lead
                </th>
                <th className="w-[11%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Customer
                </th>
                <th className="w-[10%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Address
                </th>
                <th className="w-[11%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Contacts
                </th>
                <th className="w-[6%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Product
                </th>
                <th className="w-[13%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Callback Time
                </th>
                <th className="w-[15%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Notes &amp; Call Log
                </th>
                <th className="w-[6%] border-b border-r border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Staff
                </th>
                <th className="w-[19%] border-b border-slate-200 px-1.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  Outcomes &amp; Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={!isCompletedTab && canEdit ? 10 : 9} className="px-4 py-14 text-center">
                    <BellAlertIcon className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                    <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                      No reminders in {selectedTabLabel.toLowerCase()}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {search ? 'Try adjusting your search or filters.' : 'You are clear for this part of the callback queue.'}
                    </p>
                  </td>
                </tr>
              ) : (
                displayedItems.map((reminder, index) => {
                  const csv = getCsvData(reminder.lead.csvData);
                  const timing = getTiming(reminder);
                  const address = [csv.address, csv.city].filter(Boolean).join(', ');
                  const isChecked = selectedReminderIds.includes(reminder.id);
                  return (
                    <tr
                      key={reminder.id}
                      className={`border-l-4 ${timing.edge} ${
                        index % 2 === 0
                          ? 'bg-white dark:bg-slate-900'
                          : 'bg-slate-50/70 dark:bg-slate-800/35'
                      } transition-colors hover:bg-blue-50/40 dark:hover:bg-blue-950/20`}
                    >
                      {!isCompletedTab && canEdit && (
                        <td className="border-b border-r border-slate-200 px-1.5 py-2 text-center align-top dark:border-slate-700">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(reminder.id)}
                            aria-label={`Select reminder for lead ${reminder.lead.number}`}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </td>
                      )}
                      <td className="border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700">
                        <Link
                          href={`/leads/${reminder.lead.id}`}
                          className="inline-flex rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700"
                        >
                          #{reminder.lead.number}
                        </Link>
                        <LeadStatusBadge
                          status={reminder.lead.status}
                          attempts={reminder.lead.callAttempts}
                        />
                      </td>
                      <td
                        className="border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700"
                        title={csv.name || 'Unnamed'}
                      >
                        <div className="truncate font-bold text-slate-900 dark:text-white">
                          {csv.name || 'Unnamed'}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          Lead {format(new Date(reminder.lead.createdAt), 'MMM d')}
                        </div>
                      </td>
                      <td
                        className="border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700"
                        title={address}
                      >
                        <span className="line-clamp-2">{address || '—'}</span>
                      </td>
                      <td className="space-y-1 border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700">
                        <div>
                          <ContactValue phone={csv.phone} />
                        </div>
                        {csv.secondPhone && (
                          <div>
                            <ContactValue phone={csv.secondPhone} />
                          </div>
                        )}
                      </td>
                      <td
                        className="truncate border-b border-r border-slate-200 px-2 py-2 align-top font-semibold dark:border-slate-700"
                        title={reminder.lead.product.name}
                      >
                        {reminder.lead.product.code || reminder.lead.product.name}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700">
                        <span
                          className={`inline-flex items-start gap-1 rounded border px-2 py-1 font-bold tabular-nums ${timing.badge}`}
                        >
                          <ClockIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            <span className="block text-[9.5px] uppercase tracking-wide">
                              {timing.label}
                            </span>
                            <span className="block">{format(new Date(reminder.remindAt), 'MMM d, h:mm a')}</span>
                            {timing.relative && (
                              <span className="block text-[9.5px] font-medium opacity-80">
                                {timing.relative}
                              </span>
                            )}
                          </span>
                        </span>
                        {reminder.completedBy?.name && (
                          <div className="mt-1 text-[10px] text-slate-500">
                            By {reminder.completedBy.name}
                          </div>
                        )}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700">
                        {renderNotesCell(reminder)}
                      </td>
                      <td
                        className="truncate border-b border-r border-slate-200 px-2 py-2 align-top dark:border-slate-700"
                        title={reminder.lead.assignedTo?.name || ''}
                      >
                        {reminder.lead.assignedTo?.name || '—'}
                      </td>
                      <td className="border-b border-slate-200 px-1.5 py-2 align-top dark:border-slate-700">
                        {renderActions(reminder, true)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile / Tablet Card View */}
        <div className="divide-y divide-slate-200 dark:divide-slate-700 xl:hidden">
          {displayedItems.length === 0 ? (
            <div className="px-4 py-14 text-center">
              <BellAlertIcon className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                No reminders in {selectedTabLabel.toLowerCase()}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {search ? 'Try adjusting your search or filters.' : 'You are clear for this part of the callback queue.'}
              </p>
            </div>
          ) : (
            displayedItems.map((reminder, index) => {
              const csv = getCsvData(reminder.lead.csvData);
              const timing = getTiming(reminder);
              const address = [csv.address, csv.city].filter(Boolean).join(', ');
              const isChecked = selectedReminderIds.includes(reminder.id);
              return (
                <article
                  key={reminder.id}
                  className={`border-l-4 p-3.5 ${timing.edge} ${
                    index % 2 === 0
                      ? 'bg-white dark:bg-slate-900'
                      : 'bg-slate-50/70 dark:bg-slate-800/35'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isCompletedTab && canEdit && (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(reminder.id)}
                          aria-label={`Select reminder for lead ${reminder.lead.number}`}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                      )}
                      <Link
                        href={`/leads/${reminder.lead.id}`}
                        className="rounded bg-blue-600 px-2 py-1 text-xs font-bold text-white"
                      >
                        Lead #{reminder.lead.number}
                      </Link>
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-bold ${timing.badge}`}
                      >
                        <ClockIcon className="h-3.5 w-3.5" />
                        {timing.label} · {format(new Date(reminder.remindAt), 'MMM d, h:mm a')}
                      </span>
                      <LeadStatusBadge
                        status={reminder.lead.status}
                        attempts={reminder.lead.callAttempts}
                      />
                    </div>
                    <span className="text-[10px] font-medium text-slate-500">
                      {timing.relative}
                    </span>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
                    <CardField label="Customer Name">{csv.name || 'Unnamed'}</CardField>
                    <CardField label="Address">{address || '—'}</CardField>
                    <CardField label="Contact No. 1">
                      <ContactValue phone={csv.phone} />
                    </CardField>
                    {csv.secondPhone && (
                      <CardField label="Contact No. 2">
                        <ContactValue phone={csv.secondPhone} />
                      </CardField>
                    )}
                    <CardField label="Product">
                      {reminder.lead.product.code || reminder.lead.product.name}
                    </CardField>
                    <CardField label="Staff">{reminder.lead.assignedTo?.name || '—'}</CardField>
                    <div className="col-span-2 md:col-span-3">
                      <CardField label="Callback &amp; Call Notes">
                        {renderNotesCell(reminder)}
                      </CardField>
                    </div>
                  </dl>

                  <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700">
                    {renderActions(reminder)}
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Pagination Footer */}
        {filteredItems.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs dark:border-slate-700 dark:bg-slate-950/40">
            <span className="text-slate-600 dark:text-slate-400">
              Showing {(currentPage - 1) * pageSize + 1}–
              {Math.min(currentPage * pageSize, filteredItems.length)} of {filteredItems.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <ChevronLeftIcon className="h-3.5 w-3.5" /> Prev
              </button>
              <span className="px-2 font-semibold text-slate-700 dark:text-slate-200">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Next <ChevronRightIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* No Answer Quick Follow-up Dialog */}
      {noAnswerPrompt && (
        <div className="fixed inset-0 z-[65] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="no-answer-dialog-title"
            className="w-full border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:max-w-md sm:rounded-xl"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300">
                <NoSymbolIcon className="h-5 w-5" />
              </span>
              <div>
                <h2 id="no-answer-dialog-title" className="text-sm font-bold text-slate-900 dark:text-white">
                  Lead #{noAnswerPrompt.lead.number} — Customer didn&apos;t answer
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Log this call attempt (#{(noAnswerPrompt.lead.callAttempts ?? 0) + 1}) and choose when to try again:
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pendingId === noAnswerPrompt.id}
                onClick={() =>
                  void handleNoAnswerAndSnooze(
                    noAnswerPrompt,
                    new Date(Date.now() + 2 * 60 * 60 * 1000),
                  )
                }
                className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2.5 text-left text-xs font-bold text-orange-900 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200"
              >
                <span className="block">Retry in 2 hours</span>
                <span className="text-[11px] font-normal opacity-80">
                  {format(new Date(Date.now() + 2 * 60 * 60 * 1000), 'h:mm a')}
                </span>
              </button>
              <button
                type="button"
                disabled={pendingId === noAnswerPrompt.id}
                onClick={() => void handleNoAnswerAndSnooze(noAnswerPrompt, tomorrowMorning())}
                className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2.5 text-left text-xs font-bold text-orange-900 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200"
              >
                <span className="block">Retry tomorrow</span>
                <span className="text-[11px] font-normal opacity-80">9:00 AM</span>
              </button>
              <button
                type="button"
                disabled={pendingId === noAnswerPrompt.id}
                onClick={() =>
                  void completeReminder(noAnswerPrompt, {
                    outcomeStatus: 'NO_ANSWER',
                    outcomeNote: 'Callback attempt — no answer (closed without reschedule)',
                  }).then(() => setNoAnswerPrompt(null))
                }
                className="col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Log No Answer &amp; close reminder (do not reschedule)
              </button>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setNoAnswerPrompt(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Snooze Confirmation Dialog */}
      {snoozePreview && (
        <div className="fixed inset-0 z-[65] flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-4">
          <section
            ref={snoozeDialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="snooze-confirm-title"
            aria-describedby="snooze-confirm-description"
            className="w-full border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:max-w-sm sm:rounded-xl"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                <ClockIcon className="h-5 w-5" />
              </span>
              <div>
                <h2 id="snooze-confirm-title" className="text-sm font-bold text-slate-900 dark:text-white">
                  Snooze lead #{snoozePreview.reminder.lead.number}?
                </h2>
                <p id="snooze-confirm-description" className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">
                  This reminder will return to the queue on{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {format(snoozePreview.nextTime, 'EEEE, MMMM d')} at{' '}
                    {format(snoozePreview.nextTime, 'h:mm a')}
                  </strong>
                  .
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSnoozePreview(null)}
                disabled={pendingId === snoozePreview.reminder.id}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Keep current time
              </button>
              <button
                type="button"
                data-snooze-autofocus
                onClick={() => void snoozeReminder(snoozePreview.reminder, snoozePreview.nextTime)}
                disabled={pendingId === snoozePreview.reminder.id}
                className="rounded-md bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 disabled:cursor-wait disabled:opacity-50 dark:focus:ring-offset-slate-900"
              >
                {pendingId === snoozePreview.reminder.id ? 'Snoozing…' : 'Confirm snooze'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Single Reschedule / Remove Modal */}
      {editingReminder && (
        <LeadReminderModal
          isOpen
          onClose={() => setEditingReminder(null)}
          leadId={editingReminder.lead.id}
          leadLabel={`Lead #${editingReminder.lead.number}`}
          existingReminder={editingReminder}
          onSaved={(saved) => {
            setItems((current) =>
              current.map((item) =>
                item.id === editingReminder.id
                  ? {
                      ...item,
                      id: saved.id,
                      remindAt: saved.remindAt,
                      note: saved.note,
                      status: saved.status ?? item.status,
                    }
                  : item,
              ),
            );
            setEditingReminder(null);
            router.refresh();
          }}
          onCancelled={(cancelledId) => {
            setItems((current) =>
              current.filter((item) => item.id !== cancelledId && item.id !== editingReminder.id),
            );
            setEditingReminder(null);
            router.refresh();
          }}
        />
      )}

      {/* Bulk Reschedule Modal */}
      {bulkRescheduleLeadIds && (
        <LeadReminderModal
          isOpen
          onClose={() => setBulkRescheduleLeadIds(null)}
          leadIds={bulkRescheduleLeadIds}
          leadLabel={`${bulkRescheduleLeadIds.length} selected callback${
            bulkRescheduleLeadIds.length === 1 ? '' : 's'
          }`}
          onBulkSaved={({ remindAt, note }) => {
            setItems((current) =>
              current.map((item) =>
                bulkRescheduleLeadIds.includes(item.lead.id)
                  ? { ...item, remindAt, note }
                  : item,
              ),
            );
            setSelectedReminderIds([]);
            setBulkRescheduleLeadIds(null);
            router.refresh();
          }}
        />
      )}

      {/* Inline Notes & Call Log Drawer */}
      {notesReminder && (
        <LeadNotesModal
          isOpen
          onClose={() => setNotesReminder(null)}
          leadId={notesReminder.lead.id}
          leadLabel={`Lead #${notesReminder.lead.number}`}
          customerName={getCsvData(notesReminder.lead.csvData).name}
          initialDeliveryNote={extractDeliveryNote(notesReminder.lead)}
          initialInternalNote={extractInternalNote(notesReminder.lead)}
          canEdit={canEdit}
          onSaved={({ leadId, deliveryNote, internalNotes, historyCount }) => {
            const patchLead = (item: RemindLeadReminder): RemindLeadReminder =>
              item.lead.id === leadId
                ? {
                    ...item,
                    lead: {
                      ...item.lead,
                      notes: deliveryNote || null,
                      internalNotes: internalNotes || null,
                      _count: { leadNotes: historyCount },
                    },
                  }
                : item;
            setItems((current) => current.map(patchLead));
            setCompletedItems((current) => current.map(patchLead));
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
