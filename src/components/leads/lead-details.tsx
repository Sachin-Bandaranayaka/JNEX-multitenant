'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { format, formatDistanceToNow, isToday } from 'date-fns';
import { toast } from 'sonner';
import { extractDeliveryNote, extractInternalNote } from '@/lib/lead-notes';
import { LeadEditModal } from './lead-edit-modal';
import {
    BellAlertIcon,
    CalendarIcon,
    ChatBubbleLeftIcon,
    ChatBubbleLeftRightIcon,
    CheckIcon,
    ClipboardDocumentListIcon,
    ClockIcon,
    CubeIcon,
    ExclamationTriangleIcon,
    MapPinIcon,
    PhoneIcon,
    PlusIcon,
    ShieldCheckIcon,
    ShoppingCartIcon,
    TagIcon,
    TruckIcon,
    UserIcon,
} from '@heroicons/react/24/outline';

interface Product {
    id: string;
    name: string;
    code: string;
    price: number;
}

interface User {
    id: string;
    name: string | null;
    email: string;
}

interface Order {
    id: string;
    number?: number;
    orderCode?: string | null;
    status: string;
    product: Product;
    quantity: number;
    createdAt: Date;
}

interface ReminderRecord {
    id: string;
    remindAt: string | Date;
    note: string | null;
    status: 'PENDING' | 'COMPLETED' | 'CANCELLED' | string;
    createdAt: string | Date;
    completedAt?: string | Date | null;
    createdBy?: { id: string; name: string | null } | null;
    completedBy?: { id: string; name: string | null } | null;
}

interface NoteRecord {
    id: string;
    content: string;
    type: 'INTERNAL' | 'DELIVERY' | string;
    createdAt: string | Date;
    author?: {
        id: string;
        name: string | null;
        email?: string | null;
        role?: string | null;
    } | null;
}

export interface Lead {
    id: string;
    number?: number;
    csvData: {
        name: string;
        phone: string;
        secondPhone?: string;
        email?: string | null;
        address: string;
        city: string;
        source: string;
        notes?: string;
        quantity?: number;
        discount?: number;
    };
    notes?: string | null;
    internalNotes?: string | null;
    callAttempts?: number;
    productCode: string;
    status: string;
    product: Product;
    assignedTo: User | null;
    createdAt: Date;
    order?: Order | null;
    reminders?: ReminderRecord[];
    leadNotes?: NoteRecord[];
}

interface LeadDetailsProps {
    lead: Lead;
    canEdit?: boolean;
    onRefresh?: () => Promise<void> | void;
    onOpenNotes?: () => void;
    onOpenReminder?: () => void;
}

interface PotentialDuplicate {
    productName: string;
    customerName: string;
    confirmedDate: string;
}

const STATUS_OPTIONS = [
    { value: 'PENDING', label: 'Pending', color: 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20' },
    { value: 'NO_ANSWER', label: 'No Answer', color: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' },
    { value: 'REJECTED', label: 'Rejected', color: 'bg-destructive/10 text-destructive border-destructive/20' },
    { value: 'CONFIRMED', label: 'Confirmed', color: 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20' },
];

const QUICK_NOTE_CHIPS = [
    'Rang out — no answer',
    'Busy — call back later',
    'Waiting on payday',
    'Verified address',
];

function cleanPhone(phone?: string) {
    return phone?.replace(/[^0-9+]/g, '') ?? '';
}

function whatsappPhone(phone?: string) {
    const cleaned = cleanPhone(phone);
    return cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
}

function ConfirmationModal({
    isOpen,
    onClose,
    onConfirm,
    duplicates,
    isCreating,
}: {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    duplicates: PotentialDuplicate[];
    isCreating: boolean;
}) {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-2xl rounded-xl bg-card p-6 shadow-xl ring-1 ring-border"
            >
                <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 rounded-full bg-yellow-500/10 text-yellow-500">
                        <ExclamationTriangleIcon className="w-6 h-6" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-foreground">Potential Duplicate Leads Found</h2>
                        <p className="text-sm text-muted-foreground">
                            This customer has recently purchased similar products from other companies.
                        </p>
                    </div>
                </div>

                <div className="mt-4 max-h-[50vh] overflow-y-auto rounded-lg border border-border">
                    <table className="min-w-full divide-y divide-border">
                        <thead className="bg-muted/50 sticky top-0">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Product Name</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Customer Name</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Confirmed Date</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border bg-card">
                            {duplicates.map((item, index) => (
                                <tr key={index} className="hover:bg-muted/50 transition-colors">
                                    <td className="whitespace-nowrap px-4 py-3 text-sm text-foreground">{item.productName}</td>
                                    <td className="whitespace-nowrap px-4 py-3 text-sm text-foreground">{item.customerName}</td>
                                    <td className="whitespace-nowrap px-4 py-3 text-sm text-muted-foreground">{format(new Date(item.confirmedDate), 'MMM d, yyyy')}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <div className="mt-6 flex justify-end gap-3">
                    <button
                        onClick={onClose}
                        disabled={isCreating}
                        className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={onConfirm}
                        disabled={isCreating}
                        className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {isCreating ? 'Creating...' : 'Proceed Anyway'}
                    </button>
                </div>
            </motion.div>
        </div>
    );
}

export function LeadDetails({
    lead,
    canEdit = true,
    onRefresh,
    onOpenNotes,
    onOpenReminder,
}: LeadDetailsProps) {
    const router = useRouter();
    const [isLoading, setIsLoading] = useState(false);
    const [isReminderBusy, setIsReminderBusy] = useState(false);
    const [isNoteSaving, setIsNoteSaving] = useState(false);
    const [quickNote, setQuickNote] = useState('');
    const [showPastReminders, setShowPastReminders] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [products] = useState<Product[]>([lead.product]);
    const [isConfirmationModalOpen, setIsConfirmationModalOpen] = useState(false);
    const [potentialDuplicates] = useState<PotentialDuplicate[]>([]);

    const isOpenLead = lead.status === 'PENDING' || lead.status === 'NO_ANSWER';
    const activeReminder = lead.reminders?.find((r) => r.status === 'PENDING') ?? null;
    const pastReminders = (lead.reminders ?? []).filter((r) => r.status !== 'PENDING');
    const deliveryNote = extractDeliveryNote(lead);
    const latestInternalNote = extractInternalNote(lead);
    const noteHistory = lead.leadNotes ?? [];

    const handleCreateOrder = async () => {
        router.push(`/leads/new?leadId=${lead.id}&returnTo=${encodeURIComponent('/leads')}`);
    };

    const handleStatusChange = async (newStatus: string) => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await fetch(`/api/leads/${lead.id}/status`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: newStatus }),
            });
            if (!response.ok) {
                const data = await response.json();
                throw new Error(data.error || 'Failed to update status');
            }
            toast.success(`Lead marked as ${newStatus.replace('_', ' ').toLowerCase()}.`);
            if (onRefresh) {
                await onRefresh();
            } else {
                router.push('/leads');
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'An error occurred');
        } finally {
            setIsLoading(false);
        }
    };

    const handleCompleteReminder = async () => {
        if (!activeReminder) return;
        setIsReminderBusy(true);
        try {
            const response = await fetch(`/api/lead-reminders/${activeReminder.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'complete' }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data?.error || 'Could not complete reminder');
            toast.success('Follow-up reminder marked completed.');
            await onRefresh?.();
            router.refresh();
        } catch (caught) {
            toast.error(caught instanceof Error ? caught.message : 'Could not complete reminder');
        } finally {
            setIsReminderBusy(false);
        }
    };

    const handleQuickNoteSubmit = async (event: FormEvent) => {
        event.preventDefault();
        const trimmed = quickNote.trim();
        if (!trimmed || isNoteSaving) return;

        setIsNoteSaving(true);
        try {
            const response = await fetch(`/api/leads/${lead.id}/notes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'add_internal', content: trimmed }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data?.error || 'Failed to save internal note');
            setQuickNote('');
            toast.success('Internal call note logged.');
            await onRefresh?.();
            router.refresh();
        } catch (caught) {
            toast.error(caught instanceof Error ? caught.message : 'Failed to save internal note');
        } finally {
            setIsNoteSaving(false);
        }
    };

    const StatusBadge = ({ status }: { status: string }) => {
        const option = STATUS_OPTIONS.find(o => o.value === status) || { label: status, color: 'bg-muted text-muted-foreground border-border' };
        return (
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${option.color}`}>
                {option.label}
            </span>
        );
    };

    const activeRemindAt = activeReminder ? new Date(activeReminder.remindAt) : null;
    const isReminderDue = Boolean(activeRemindAt && activeRemindAt.getTime() <= Date.now());
    const isReminderToday = Boolean(activeRemindAt && !isReminderDue && isToday(activeRemindAt));

    return (
        <>
            {isOpenLead && (
                <section className="mb-6 rounded-xl border border-amber-200 bg-amber-50/90 p-4 shadow-sm dark:border-amber-900/60 dark:bg-amber-950/30" aria-label="Call outcome actions">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">Call Desk</p>
                                <StatusBadge status={lead.status} />
                                {(lead.callAttempts ?? 0) > 0 && (
                                    <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-xs font-bold text-amber-950 dark:bg-amber-900/60 dark:text-amber-100">
                                        {lead.callAttempts} call attempt{lead.callAttempts === 1 ? '' : 's'}
                                    </span>
                                )}
                            </div>
                            <p className="mt-1 truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                                {(lead.csvData as any).name || 'Customer'} · {lead.csvData.phone}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <a
                                href={`tel:${cleanPhone(lead.csvData.phone)}`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                                <PhoneIcon className="h-3.5 w-3.5 text-blue-600" />
                                Call
                            </a>
                            <a
                                href={`https://wa.me/${whatsappPhone(lead.csvData.phone)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                                <ChatBubbleLeftIcon className="h-3.5 w-3.5" />
                                WhatsApp
                            </a>
                            {canEdit && onOpenReminder && (
                                <button
                                    type="button"
                                    onClick={onOpenReminder}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200"
                                >
                                    <ClockIcon className="h-3.5 w-3.5" />
                                    {activeReminder ? 'Reschedule' : 'Callback'}
                                </button>
                            )}
                            {canEdit && (
                                <>
                                    <button
                                        onClick={() => handleStatusChange('NO_ANSWER')}
                                        disabled={isLoading}
                                        className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-800 hover:bg-orange-100 disabled:opacity-50 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200"
                                    >
                                        No Answer
                                    </button>
                                    <button
                                        onClick={() => {
                                            if (window.confirm('Reject this lead?')) void handleStatusChange('REJECTED');
                                        }}
                                        disabled={isLoading}
                                        className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-300"
                                    >
                                        Reject
                                    </button>
                                    <button
                                        onClick={() => void handleCreateOrder()}
                                        disabled={isLoading}
                                        className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
                                    >
                                        {isLoading ? 'Processing…' : 'Confirm Order'}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                    {error && <p className="mt-2 text-sm font-medium text-red-700 dark:text-red-300" role="alert">{error}</p>}
                </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left Column: Customer, Notes & Call Log, Product Info */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Customer Information Card */}
                    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                        <div className="px-6 py-4 border-b border-border flex items-center gap-2">
                            <UserIcon className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-foreground">Customer Information</h3>
                        </div>
                        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Name</dt>
                                <dd className="text-base font-medium text-foreground">
                                    {(lead.csvData as any).name || (lead.csvData as any).customer_name || 'Unnamed Lead'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Phone</dt>
                                <dd className="text-base font-medium text-foreground flex items-center gap-2">
                                    <PhoneIcon className="w-4 h-4 text-muted-foreground" />
                                    <a href={`tel:${cleanPhone(lead.csvData.phone)}`} className="hover:underline">
                                        {lead.csvData.phone}
                                    </a>
                                </dd>
                            </div>
                            {lead.csvData.secondPhone && (
                                <div>
                                    <dt className="text-sm font-medium text-muted-foreground mb-1">Second Phone</dt>
                                    <dd className="text-base font-medium text-foreground flex items-center gap-2">
                                        <PhoneIcon className="w-4 h-4 text-muted-foreground" />
                                        <a href={`tel:${cleanPhone(lead.csvData.secondPhone)}`} className="hover:underline">
                                            {lead.csvData.secondPhone}
                                        </a>
                                    </dd>
                                </div>
                            )}
                            {((lead.csvData as any).email) && (
                                <div>
                                    <dt className="text-sm font-medium text-muted-foreground mb-1">Email</dt>
                                    <dd className="text-base font-medium text-foreground">{(lead.csvData as any).email}</dd>
                                </div>
                            )}
                            <div className="sm:col-span-2">
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Address</dt>
                                <dd className="text-base font-medium text-foreground flex items-start gap-2">
                                    <MapPinIcon className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                                    <span>
                                        {lead.csvData.address}
                                        {((lead.csvData as any).city || (lead.csvData as any).customer_city) && `, ${(lead.csvData as any).city || (lead.csvData as any).customer_city}`}
                                    </span>
                                </dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Source</dt>
                                <dd className="text-base font-medium text-foreground flex items-center gap-2">
                                    <TagIcon className="w-4 h-4 text-muted-foreground" />
                                    {(lead.csvData as any).source || (lead.csvData as any).customer_source || 'N/A'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Created</dt>
                                <dd className="text-base font-medium text-foreground flex items-center gap-2">
                                    <CalendarIcon className="w-4 h-4 text-muted-foreground" />
                                    {format(new Date(lead.createdAt), 'PPp')}
                                </dd>
                            </div>
                            <div className="sm:col-span-2">
                                <div className="mb-1.5 flex items-center justify-between gap-2">
                                    <dt className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                                        <TruckIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                                        Delivery / Invoice Note
                                    </dt>
                                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                                        Prints on Invoice
                                    </span>
                                </div>
                                <dd className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-foreground">
                                    {deliveryNote || <span className="text-muted-foreground">No delivery instructions recorded.</span>}
                                </dd>
                            </div>
                        </div>
                    </div>

                    {/* Internal Notes & Call Activity Card */}
                    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <ChatBubbleLeftRightIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                                <h3 className="font-semibold text-foreground">Internal Call Notes &amp; Activity</h3>
                                <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                                    <ShieldCheckIcon className="h-3 w-3" />
                                    Staff Only
                                </span>
                            </div>
                            {onOpenNotes && (
                                <button
                                    type="button"
                                    onClick={onOpenNotes}
                                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                    Open Notes Drawer →
                                </button>
                            )}
                        </div>
                        <div className="p-6 space-y-5">
                            {canEdit && (
                                <form onSubmit={handleQuickNoteSubmit} className="space-y-2.5">
                                    <div className="flex flex-wrap gap-1.5">
                                        {QUICK_NOTE_CHIPS.map((chip) => (
                                            <button
                                                key={chip}
                                                type="button"
                                                onClick={() =>
                                                    setQuickNote((prev) => (prev.trim() ? `${prev.trim()} · ${chip}` : chip))
                                                }
                                                className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground/80 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-200"
                                            >
                                                + {chip}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="flex flex-col gap-2 sm:flex-row">
                                        <input
                                            type="text"
                                            maxLength={2000}
                                            value={quickNote}
                                            onChange={(event) => setQuickNote(event.target.value)}
                                            placeholder="Log an internal call outcome or private staff note…"
                                            className="flex-1 rounded-lg border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                                        />
                                        <button
                                            type="submit"
                                            disabled={isNoteSaving || !quickNote.trim()}
                                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                                        >
                                            <PlusIcon className="h-4 w-4" />
                                            {isNoteSaving ? 'Saving…' : 'Log Note'}
                                        </button>
                                    </div>
                                </form>
                            )}

                            {noteHistory.length > 0 ? (
                                <ol className="space-y-3">
                                    {noteHistory.slice(0, 8).map((entry) => {
                                        const isDelivery = entry.type === 'DELIVERY';
                                        const createdAt = new Date(entry.createdAt);
                                        return (
                                            <li
                                                key={entry.id}
                                                className="rounded-lg border border-border bg-muted/25 p-3.5"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-foreground">
                                                            {entry.author?.name || 'Staff'}
                                                        </span>
                                                        <span
                                                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                                                isDelivery
                                                                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                                                    : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                            }`}
                                                        >
                                                            {isDelivery ? 'Invoice Note' : 'Internal'}
                                                        </span>
                                                    </div>
                                                    <span className="text-muted-foreground" title={format(createdAt, 'PPpp')}>
                                                        {formatDistanceToNow(createdAt, { addSuffix: true })}
                                                    </span>
                                                </div>
                                                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-foreground/90">
                                                    {entry.content}
                                                </p>
                                            </li>
                                        );
                                    })}
                                </ol>
                            ) : latestInternalNote ? (
                                <div className="rounded-lg border border-border bg-muted/25 p-3.5 text-sm text-foreground">
                                    {latestInternalNote}
                                </div>
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    No internal call notes logged yet.
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Product Information Card */}
                    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                        <div className="px-6 py-4 border-b border-border flex items-center gap-2">
                            <CubeIcon className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-foreground">Product Information</h3>
                        </div>
                        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Product Name</dt>
                                <dd className="text-lg font-medium text-foreground">{lead.product.name}</dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Product Code</dt>
                                <dd className="text-base font-mono text-foreground bg-muted/50 px-2 py-1 rounded inline-block">
                                    {lead.product.code}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Price</dt>
                                <dd className="text-lg font-medium text-foreground flex items-center gap-1">
                                    <span className="text-muted-foreground text-sm">LKR</span>
                                    {lead.product.price.toLocaleString()}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Quantity</dt>
                                <dd className="text-lg font-medium text-foreground">
                                    {(lead.csvData as any).quantity || 1}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-sm font-medium text-muted-foreground mb-1">Discount</dt>
                                <dd className="text-lg font-medium text-foreground flex items-center gap-1">
                                    <span className="text-muted-foreground text-sm">LKR</span>
                                    {(lead.csvData as any).discount ? (lead.csvData as any).discount.toLocaleString() : '0'}
                                </dd>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Column: Follow-up Reminder, Status, Order */}
                <div className="space-y-6">
                    {/* Follow-up Reminder Card */}
                    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                        <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <BellAlertIcon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                                <h3 className="font-semibold text-foreground">Follow-up Reminder</h3>
                            </div>
                            {activeReminder && (
                                <span
                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                        isReminderDue
                                            ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200'
                                            : isReminderToday
                                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                                                : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200'
                                    }`}
                                >
                                    {isReminderDue ? 'Due now' : isReminderToday ? 'Today' : 'Scheduled'}
                                </span>
                            )}
                        </div>
                        <div className="p-6 space-y-4">
                            {activeReminder && activeRemindAt ? (
                                <div className="space-y-3">
                                    <div
                                        className={`rounded-lg border p-3.5 ${
                                            isReminderDue
                                                ? 'border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30'
                                                : 'border-blue-200 bg-blue-50/60 dark:border-blue-900/60 dark:bg-blue-950/30'
                                        }`}
                                    >
                                        <p className="text-sm font-bold text-foreground">
                                            {format(activeRemindAt, 'EEE, MMM d, yyyy · h:mm a')}
                                        </p>
                                        <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                                            {formatDistanceToNow(activeRemindAt, { addSuffix: true })}
                                        </p>
                                        {activeReminder.note && (
                                            <p className="mt-2 rounded bg-background/80 p-2 text-xs text-foreground">
                                                {activeReminder.note}
                                            </p>
                                        )}
                                    </div>
                                    {canEdit && (
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                disabled={isReminderBusy}
                                                onClick={() => void handleCompleteReminder()}
                                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                            >
                                                <CheckIcon className="h-3.5 w-3.5" />
                                                Mark Done
                                            </button>
                                            {onOpenReminder && (
                                                <button
                                                    type="button"
                                                    disabled={isReminderBusy}
                                                    onClick={onOpenReminder}
                                                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                                                >
                                                    Reschedule / Remove
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <p className="text-sm text-muted-foreground">
                                        {isOpenLead
                                            ? 'No active callback scheduled for this lead.'
                                            : 'Reminders are closed because this lead is already resolved.'}
                                    </p>
                                    {canEdit && isOpenLead && onOpenReminder && (
                                        <button
                                            type="button"
                                            onClick={onOpenReminder}
                                            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200"
                                        >
                                            <ClockIcon className="h-4 w-4" />
                                            Schedule Follow-up
                                        </button>
                                    )}
                                </div>
                            )}

                            {pastReminders.length > 0 && (
                                <div className="border-t border-border pt-3">
                                    <button
                                        type="button"
                                        onClick={() => setShowPastReminders((open) => !open)}
                                        className="flex w-full items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground"
                                    >
                                        <span>Callback History ({pastReminders.length})</span>
                                        <span>{showPastReminders ? 'Hide' : 'Show'}</span>
                                    </button>
                                    {showPastReminders && (
                                        <ul className="mt-2.5 space-y-2">
                                            {pastReminders.slice(0, 10).map((item) => (
                                                <li key={item.id} className="rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="font-semibold text-foreground">
                                                            {format(new Date(item.remindAt), 'MMM d, h:mm a')}
                                                        </span>
                                                        <span
                                                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                                                item.status === 'COMPLETED'
                                                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                                            }`}
                                                        >
                                                            {item.status.toLowerCase()}
                                                        </span>
                                                    </div>
                                                    {item.note && (
                                                        <p className="mt-1 text-muted-foreground">{item.note}</p>
                                                    )}
                                                    {(item.completedBy?.name || item.createdBy?.name) && (
                                                        <p className="mt-1 text-[11px] text-muted-foreground">
                                                            {item.completedBy?.name
                                                                ? `Closed by ${item.completedBy.name}`
                                                                : `Scheduled by ${item.createdBy?.name}`}
                                                        </p>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Status Card */}
                    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                        <div className="px-6 py-4 border-b border-border flex items-center gap-2">
                            <ClipboardDocumentListIcon className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-foreground">Lead Status</h3>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium text-muted-foreground">Current Status</span>
                                <StatusBadge status={lead.status} />
                            </div>
                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">Assigned Staff</span>
                                <span className="font-medium text-foreground">{lead.assignedTo?.name || 'Unassigned'}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">Call Attempts</span>
                                <span className="font-semibold tabular-nums text-foreground">{lead.callAttempts ?? 0}</span>
                            </div>

                            {canEdit && lead.status !== 'CONFIRMED' && (
                                <div className="space-y-2.5 pt-4 border-t border-border">
                                    <label htmlFor="lead-detail-status-select" className="text-sm font-medium text-foreground">
                                        Update Status
                                    </label>
                                    <select
                                        id="lead-detail-status-select"
                                        value={lead.status}
                                        onChange={(e) => void handleStatusChange(e.target.value)}
                                        disabled={isLoading}
                                        className="block w-full rounded-lg border-input bg-background text-foreground shadow-sm focus:border-primary focus:ring-primary sm:text-sm py-2.5"
                                    >
                                        {STATUS_OPTIONS.map(option => (
                                            <option key={option.value} value={option.value}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Order Information Card (if exists) */}
                    {lead.order && (
                        <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                            <div className="px-6 py-4 border-b border-border flex items-center gap-2">
                                <ShoppingCartIcon className="w-5 h-5 text-primary" />
                                <h3 className="font-semibold text-foreground">Associated Order</h3>
                            </div>
                            <div className="p-6 space-y-4">
                                <div className="flex justify-between items-center">
                                    <span className="text-sm text-muted-foreground">Order</span>
                                    <span className="text-sm font-mono font-semibold text-foreground">
                                        {lead.order.orderCode || (lead.order.number ? `#${lead.order.number}` : `${lead.order.id.slice(0, 8)}...`)}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-sm text-muted-foreground">Status</span>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary">
                                        {lead.order.status}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-sm text-muted-foreground">Created</span>
                                    <span className="text-sm text-foreground">{format(new Date(lead.order.createdAt), 'PP')}</span>
                                </div>
                                <button
                                    onClick={() => router.push(`/orders/${lead.order?.id}`)}
                                    className="w-full mt-2 flex items-center justify-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
                                >
                                    View Order
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {error && (
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="fixed bottom-4 right-4 z-50 rounded-lg bg-destructive text-destructive-foreground px-4 py-3 shadow-lg"
                >
                    {error}
                </motion.div>
            )}

            <LeadEditModal
                isOpen={isEditModalOpen}
                onClose={() => setIsEditModalOpen(false)}
                lead={lead}
                products={products}
            />

            <ConfirmationModal
                isOpen={isConfirmationModalOpen}
                onClose={() => setIsConfirmationModalOpen(false)}
                onConfirm={() => void handleCreateOrder()}
                duplicates={potentialDuplicates}
                isCreating={isLoading}
            />
        </>
    );
}
