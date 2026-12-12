'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format, formatDistanceToNow } from 'date-fns';
import {
  ChatBubbleLeftRightIcon,
  CheckIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  PlusIcon,
  ShieldCheckIcon,
  TruckIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { toast } from 'sonner';

export interface LeadNoteHistoryItem {
  id: string;
  content: string;
  type: 'INTERNAL' | 'DELIVERY';
  createdAt: string | Date;
  author?: {
    id: string;
    name: string | null;
    email?: string | null;
    role?: string | null;
  } | null;
}

export interface LeadNotesUpdatedPayload {
  leadId: string;
  deliveryNote: string;
  internalNotes: string;
  historyCount: number;
}

interface LeadNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  leadId: string;
  leadLabel?: string;
  customerName?: string;
  initialDeliveryNote?: string | null;
  initialInternalNote?: string | null;
  initialTab?: 'internal' | 'delivery';
  canEdit?: boolean;
  onSaved?: (payload: LeadNotesUpdatedPayload) => void;
}

const QUICK_CALL_SNIPPETS = [
  'Rang out — no answer',
  'Line busy — try again later',
  'Asked to call back after work',
  'Waiting for payday to confirm',
  'Confirmed address & quantity',
  'Discussed price / discount',
];

function authorInitials(name?: string | null, email?: string | null) {
  const source = (name || email || 'Staff').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function LeadNotesModal({
  isOpen,
  onClose,
  leadId,
  leadLabel,
  customerName,
  initialDeliveryNote = '',
  initialInternalNote = '',
  initialTab = 'internal',
  canEdit = true,
  onSaved,
}: LeadNotesModalProps) {
  const [activeTab, setActiveTab] = useState<'internal' | 'delivery'>(initialTab);
  const [internalDraft, setInternalDraft] = useState('');
  const [deliveryDraft, setDeliveryDraft] = useState(initialDeliveryNote ?? '');
  const [savedDeliveryNote, setSavedDeliveryNote] = useState(initialDeliveryNote ?? '');
  const [savedInternalNote, setSavedInternalNote] = useState(initialInternalNote ?? '');
  const [history, setHistory] = useState<LeadNoteHistoryItem[]>([]);
  const [isOrderShipped, setIsOrderShipped] = useState(false);
  const [orderBadge, setOrderBadge] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const isSavingRef = useRef(false);

  isSavingRef.current = isSaving;

  const loadNotes = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/leads/${leadId}/notes`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not load notes for this lead.');
      }
      const nextDelivery = typeof data.deliveryNote === 'string' ? data.deliveryNote : '';
      const nextInternal = typeof data.internalNotes === 'string' ? data.internalNotes : '';
      setSavedDeliveryNote(nextDelivery);
      setDeliveryDraft(nextDelivery);
      setSavedInternalNote(nextInternal);
      setIsOrderShipped(Boolean(data.isOrderShipped));
      setOrderBadge(
        data.order
          ? data.order.orderCode
            ? `Order ${data.order.orderCode}`
            : `Order #${data.order.number}`
          : null,
      );
      setHistory(Array.isArray(data.history) ? data.history : []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load notes.');
    } finally {
      setIsLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setInternalDraft('');
    setDeliveryDraft(initialDeliveryNote ?? '');
    setSavedDeliveryNote(initialDeliveryNote ?? '');
    setSavedInternalNote(initialInternalNote ?? '');
    setError(null);
    void loadNotes();
  }, [isOpen, initialTab, initialDeliveryNote, initialInternalNote, loadNotes]);

  useEffect(() => {
    if (!isOpen) return;
    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFrame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLElement>('[data-notes-autofocus]')?.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSavingRef.current) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousActive?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const submitInternalNote = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = internalDraft.trim();
    if (!trimmed || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/leads/${leadId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add_internal', content: trimmed }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || 'Could not save internal note.');
      }

      const nextHistory = result.note ? [result.note as LeadNoteHistoryItem, ...history] : history;
      setHistory(nextHistory);
      setSavedInternalNote(trimmed);
      setInternalDraft('');
      toast.success('Internal call note logged.');
      onSaved?.({
        leadId,
        deliveryNote: savedDeliveryNote,
        internalNotes: trimmed,
        historyCount: nextHistory.length,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save internal note.');
    } finally {
      setIsSaving(false);
    }
  };

  const submitDeliveryNote = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving || isOrderShipped) return;

    const trimmed = deliveryDraft.trim();
    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/leads/${leadId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_delivery',
          content: trimmed || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || 'Could not update delivery note.');
      }

      const nextHistory = result.note ? [result.note as LeadNoteHistoryItem, ...history] : history;
      setHistory(nextHistory);
      setSavedDeliveryNote(trimmed);
      setDeliveryDraft(trimmed);
      toast.success(trimmed ? 'Delivery / invoice note saved.' : 'Delivery / invoice note cleared.');
      onSaved?.({
        leadId,
        deliveryNote: trimmed,
        internalNotes: savedInternalNote,
        historyCount: nextHistory.length,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update delivery note.');
    } finally {
      setIsSaving(false);
    }
  };

  const internalCount = history.filter((item) => item.type === 'INTERNAL').length;
  const deliveryChanged = deliveryDraft.trim() !== savedDeliveryNote.trim();

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex justify-end bg-slate-950/50 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-notes-drawer-title"
        className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <header className="border-b border-slate-200 bg-slate-50/80 px-5 py-4 dark:border-slate-700 dark:bg-slate-950/60">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/60">
                <ChatBubbleLeftRightIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="lead-notes-drawer-title" className="text-base font-bold text-slate-900 dark:text-white">
                    Notes &amp; Call Log
                  </h2>
                  {leadLabel && (
                    <span className="rounded bg-slate-200/80 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {leadLabel}
                    </span>
                  )}
                  {orderBadge && (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800">
                      {orderBadge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">
                  {customerName ? `${customerName} · ` : ''}Separate private staff notes from courier invoice instructions
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              aria-label="Close notes panel"
              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>

          {/* Segmented Tabs */}
          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg bg-slate-200/75 p-1 dark:bg-slate-800/90" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'internal'}
              onClick={() => setActiveTab('internal')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-bold transition-all ${
                activeTab === 'internal'
                  ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <ShieldCheckIcon className="h-4 w-4 shrink-0" />
              <span>Internal Call Log</span>
              {internalCount > 0 && (
                <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                  {internalCount}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'delivery'}
              onClick={() => setActiveTab('delivery')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-bold transition-all ${
                activeTab === 'delivery'
                  ? 'bg-white text-amber-800 shadow-sm dark:bg-slate-900 dark:text-amber-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <TruckIcon className="h-4 w-4 shrink-0" />
              <span>Delivery / Invoice</span>
              {Boolean(savedDeliveryNote.trim()) && (
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="Has delivery note" />
              )}
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === 'internal' ? (
            <div className="space-y-5">
              <div className="flex items-center gap-2 rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-[11px] font-medium text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                <ShieldCheckIcon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <span>
                  <strong>Staff only:</strong> Internal notes stay private to your team and never appear on printed invoices.
                </span>
              </div>

              {canEdit && (
                <form onSubmit={submitInternalNote} className="space-y-3">
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Quick call outcomes
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_CALL_SNIPPETS.map((snippet) => (
                        <button
                          key={snippet}
                          type="button"
                          onClick={() =>
                            setInternalDraft((current) =>
                              current.trim() ? `${current.trim()} · ${snippet}` : snippet,
                            )
                          }
                          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/50"
                        >
                          + {snippet}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="internal-call-note" className="sr-only">
                      Add internal call note
                    </label>
                    <textarea
                      id="internal-call-note"
                      data-notes-autofocus
                      rows={3}
                      maxLength={2000}
                      value={internalDraft}
                      onChange={(event) => setInternalDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                          event.preventDefault();
                          void submitInternalNote();
                        }
                      }}
                      placeholder="Write call outcome, objection, or context for the next agent…"
                      className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span>Press Ctrl/⌘ + Enter to log</span>
                      <span>{internalDraft.length}/2000</span>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSaving || !internalDraft.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <PlusIcon className="h-4 w-4" />
                      {isSaving ? 'Logging…' : 'Log Internal Note'}
                    </button>
                  </div>
                </form>
              )}

              {/* Activity Timeline */}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Note History ({history.length})
                  </h3>
                </div>

                {isLoading ? (
                  <div className="space-y-3 py-4">
                    {[1, 2].map((skeleton) => (
                      <div
                        key={skeleton}
                        className="h-20 animate-pulse rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50"
                      />
                    ))}
                  </div>
                ) : history.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center dark:border-slate-700">
                    <DocumentTextIcon className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                    <p className="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      No notes logged yet
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Record call outcomes above to build a clear timeline for your team.
                    </p>
                  </div>
                ) : (
                  <ol className="relative space-y-3 before:absolute before:bottom-3 before:left-4 before:top-3 before:w-px before:bg-slate-200 dark:before:bg-slate-700">
                    {history.map((entry) => {
                      const createdDate = new Date(entry.createdAt);
                      const isDelivery = entry.type === 'DELIVERY';
                      return (
                        <li key={entry.id} className="relative pl-10">
                          <span
                            className={`absolute left-1 top-2 flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ring-4 ring-white dark:ring-slate-900 ${
                              isDelivery
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'
                            }`}
                          >
                            {authorInitials(entry.author?.name, entry.author?.email)}
                          </span>
                          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                  {entry.author?.name || 'Staff'}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                    isDelivery
                                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                                      : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                                  }`}
                                >
                                  {isDelivery ? 'Invoice Note' : 'Internal'}
                                </span>
                              </div>
                              <time
                                dateTime={createdDate.toISOString()}
                                title={format(createdDate, 'PPpp')}
                                className="text-[11px] text-slate-500 dark:text-slate-400"
                              >
                                {formatDistanceToNow(createdDate, { addSuffix: true })}
                              </time>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                              {entry.content}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={submitDeliveryNote} className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-300/80 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <TruckIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <div>
                  <p className="font-bold">Prints on customer invoice &amp; courier label</p>
                  <p className="mt-0.5 text-[11px] opacity-90">
                    Only write delivery instructions meant for the rider or customer (e.g., landmarks, preferred delivery hours). Keep staff remarks in the Internal Call Log tab.
                  </p>
                </div>
              </div>

              {isOrderShipped && (
                <div className="flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <LockClosedIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    This order has already shipped, so the printed delivery note is locked. You can still add updates in the <strong>Internal Call Log</strong> tab.
                  </span>
                </div>
              )}

              <div>
                <label
                  htmlFor="delivery-invoice-note"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  Delivery / Invoice Instructions
                </label>
                <textarea
                  id="delivery-invoice-note"
                  rows={4}
                  maxLength={1000}
                  disabled={!canEdit || isOrderShipped || isSaving}
                  value={deliveryDraft}
                  onChange={(event) => setDeliveryDraft(event.target.value)}
                  placeholder="e.g., Call customer before delivery, house opposite temple…"
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-amber-500 focus:ring-amber-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-75 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800"
                />
                <p className="mt-1 text-right text-[11px] text-slate-500">
                  {deliveryDraft.length}/1000
                </p>
              </div>

              {canEdit && !isOrderShipped && (
                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isSaving || !savedDeliveryNote}
                    onClick={() => setDeliveryDraft('')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Clear text
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || !deliveryChanged}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckIcon className="h-4 w-4" />
                    {isSaving ? 'Saving…' : 'Save Delivery Note'}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
