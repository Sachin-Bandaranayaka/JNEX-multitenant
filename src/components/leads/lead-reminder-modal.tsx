'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format, formatDistanceToNow } from 'date-fns';
import {
  BellAlertIcon,
  CalendarDaysIcon,
  ClockIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { toast } from 'sonner';

export interface EditableLeadReminder {
  id: string;
  remindAt: string | Date;
  note: string | null;
  status?: string;
}

interface LeadReminderModalProps {
  isOpen: boolean;
  onClose: () => void;
  leadId?: string;
  /** When provided, schedules/reschedules reminders across multiple open leads in bulk. */
  leadIds?: string[];
  leadLabel?: string;
  existingReminder?: EditableLeadReminder | null;
  onSaved?: (reminder: EditableLeadReminder) => void;
  onBulkSaved?: (result: { scheduled: number; skipped: number; remindAt: string; note: string | null }) => void;
  onCancelled?: (reminderId: string) => void;
}

interface ReminderPreset {
  id: string;
  label: string;
  detail: string;
  date: Date | null;
}

const QUICK_REMINDER_NOTES = [
  'Call back after work',
  'Confirm with family / spouse',
  'Follow up on salary day',
  'Retry unreachable number',
];

const pad = (value: number) => String(value).padStart(2, '0');

function toDateTimeLocal(value: Date | string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function inMinutes(minutes: number) {
  const date = new Date(Date.now() + minutes * 60 * 1000);
  date.setSeconds(0, 0);
  return date;
}

function tomorrowAt(hour: number) {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function laterToday(reference = new Date()) {
  const date = new Date(reference);
  date.setHours(17, 0, 0, 0);

  if (date.getTime() <= reference.getTime()) {
    date.setTime(reference.getTime() + 2 * 60 * 60 * 1000);
    date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  }

  return date.getDate() === reference.getDate() ? date : null;
}

function inDays(days: number, hour = 9) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date;
}

async function getErrorMessage(response: Response, fallback: string) {
  try {
    const body = await response.json();
    return typeof body?.error === 'string' ? body.error : fallback;
  } catch {
    return fallback;
  }
}

export function LeadReminderModal({
  isOpen,
  onClose,
  leadId,
  leadIds,
  leadLabel,
  existingReminder,
  onSaved,
  onBulkSaved,
  onCancelled,
}: LeadReminderModalProps) {
  const isBulk = Boolean(leadIds && leadIds.length > 0);
  const [remindAt, setRemindAt] = useState('');
  const [note, setNote] = useState('');
  const [logToCallNotes, setLogToCallNotes] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const isSavingRef = useRef(false);

  isSavingRef.current = isSaving;

  const laterTodayDate = laterToday();
  const in30Date = inMinutes(30);
  const in2HoursDate = inMinutes(120);

  const presets: ReminderPreset[] = [
    {
      id: '30m',
      label: 'In 30 minutes',
      detail: format(in30Date, 'h:mm a'),
      date: in30Date,
    },
    {
      id: '2h',
      label: 'In 2 hours',
      detail: format(in2HoursDate, 'h:mm a'),
      date: in2HoursDate,
    },
    {
      id: 'later-today',
      label: 'Later today',
      detail: laterTodayDate ? format(laterTodayDate, 'h:mm a') : 'Unavailable today',
      date: laterTodayDate,
    },
    {
      id: 'tomorrow-am',
      label: 'Tomorrow morning',
      detail: '9:00 AM',
      date: tomorrowAt(9),
    },
    {
      id: 'tomorrow-pm',
      label: 'Tomorrow afternoon',
      detail: '2:00 PM',
      date: tomorrowAt(14),
    },
    {
      id: 'three-days',
      label: 'In 3 days',
      detail: `${format(inDays(3), 'EEE')} · 9:00 AM`,
      date: inDays(3),
    },
  ];

  useEffect(() => {
    if (!isOpen) return;

    const existingDate = existingReminder?.remindAt ? new Date(existingReminder.remindAt) : null;
    const defaultDate =
      existingDate && existingDate.getTime() > Date.now()
        ? existingDate
        : tomorrowAt(9);
    setRemindAt(toDateTimeLocal(defaultDate));
    setNote(existingReminder?.note ?? '');
    setSelectedPreset(existingDate && existingDate.getTime() > Date.now() ? null : 'tomorrow-am');
    setLogToCallNotes(false);
    setConfirmCancel(false);
    setError(null);
    setIsSaving(false);
  }, [existingReminder, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = window.requestAnimationFrame(() => {
      const target = dialogRef.current?.querySelector<HTMLElement>('[data-dialog-autofocus]');
      target?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSavingRef.current) {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      previouslyFocused?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedTime = remindAt ? new Date(remindAt) : null;
  const hasValidFutureTime = Boolean(
    selectedTime &&
      !Number.isNaN(selectedTime.getTime()) &&
      selectedTime.getTime() > Date.now(),
  );

  const handleCancelReminder = async () => {
    if (!existingReminder?.id || isSaving) return;
    if (!confirmCancel) {
      setConfirmCancel(true);
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/lead-reminders/${existingReminder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (!response.ok) {
        throw new Error(await getErrorMessage(response, 'Could not cancel this reminder.'));
      }
      toast.success('Reminder removed.');
      onCancelled?.(existingReminder.id);
      onClose();
    } catch (caughtError) {
      setError(
        caughtError instanceof Error ? caughtError.message : 'Could not cancel this reminder.',
      );
      setConfirmCancel(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!remindAt) {
      setError('Choose the date and time for this follow-up.');
      return;
    }

    const parsedDate = new Date(remindAt);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
      setError('The reminder time must be in the future.');
      return;
    }

    setIsSaving(true);
    try {
      if (isBulk && leadIds) {
        const response = await fetch('/api/leads/reminders/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'schedule',
            leadIds,
            remindAt: parsedDate.toISOString(),
            note: note.trim() || null,
          }),
        });
        if (!response.ok) {
          throw new Error(await getErrorMessage(response, 'Could not schedule bulk reminders.'));
        }
        const result = await response.json();
        toast.success(
          `Scheduled ${result.scheduled} reminder${result.scheduled === 1 ? '' : 's'}${
            result.skipped > 0 ? ` (${result.skipped} closed lead${result.skipped === 1 ? '' : 's'} skipped)` : ''
          }.`,
        );
        onBulkSaved?.(result);
        onClose();
        return;
      }

      const isRescheduling = Boolean(existingReminder?.id);
      const response = await fetch(
        isRescheduling
          ? `/api/lead-reminders/${existingReminder?.id}`
          : `/api/leads/${leadId}/reminders`,
        {
          method: isRescheduling ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            isRescheduling
              ? {
                  action: 'reschedule',
                  remindAt: parsedDate.toISOString(),
                  note: note.trim() || null,
                  ...(logToCallNotes && note.trim() ? { outcomeNote: note.trim() } : {}),
                }
              : {
                  remindAt: parsedDate.toISOString(),
                  note: note.trim() || null,
                  logToCallNotes,
                },
          ),
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response, 'Could not save this reminder.'));
      }

      const reminder = (await response.json()) as EditableLeadReminder;
      toast.success(isRescheduling ? 'Reminder rescheduled.' : 'Reminder scheduled.');
      onSaved?.(reminder);
      onClose();
    } catch (caughtError) {
      setError(
        caughtError instanceof Error ? caughtError.message : 'Could not save this reminder.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const existingTime = existingReminder?.remindAt ? new Date(existingReminder.remindAt) : null;
  const isExistingOverdue = Boolean(existingTime && existingTime.getTime() <= Date.now());

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target && !isSaving) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-reminder-title"
        className="max-h-[92vh] w-full overflow-y-auto border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:max-w-lg sm:rounded-xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 ring-1 ring-blue-200/70 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800/60">
              <BellAlertIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 id="lead-reminder-title" className="text-base font-bold text-slate-900 dark:text-white">
                {isBulk
                  ? `Schedule ${leadIds?.length} follow-up${leadIds?.length === 1 ? '' : 's'}`
                  : existingReminder
                    ? 'Reschedule follow-up'
                    : 'Schedule follow-up'}
              </h2>
              <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-300">
                {leadLabel ? `${leadLabel} · ` : ''}
                {isBulk
                  ? 'Set one callback time across all selected open leads.'
                  : 'Choose when this lead should return to the callback queue.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close reminder dialog"
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </header>

        <form onSubmit={handleSubmit}>
          <div className="space-y-4 px-5 py-4">
            {existingReminder && existingTime && !Number.isNaN(existingTime.getTime()) && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  isExistingOverdue
                    ? 'border-red-200 bg-red-50/80 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
                    : 'border-blue-200 bg-blue-50/70 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>
                    Currently scheduled: {format(existingTime, 'EEE, MMM d · h:mm a')}
                  </span>
                  <span className="rounded px-1.5 py-0.5 text-[10px] uppercase tracking-wide ring-1 ring-current/30">
                    {isExistingOverdue ? 'Due / Overdue' : formatDistanceToNow(existingTime, { addSuffix: true })}
                  </span>
                </div>
                {existingReminder.note && (
                  <p className="mt-1 line-clamp-2 text-[11px] opacity-85">
                    Note: “{existingReminder.note}”
                  </p>
                )}
              </div>
            )}

            <fieldset>
              <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Quick callback presets
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selectedPreset === preset.id}
                    disabled={!preset.date}
                    onClick={() => {
                      if (!preset.date) return;
                      setRemindAt(toDateTimeLocal(preset.date));
                      setSelectedPreset(preset.id);
                      setError(null);
                    }}
                    className={`relative flex min-h-13 items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-45 ${
                      selectedPreset === preset.id
                        ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600 dark:border-blue-400 dark:bg-blue-950/60 dark:ring-blue-400'
                        : 'border-slate-200 hover:border-blue-400 hover:bg-blue-50/60 dark:border-slate-700 dark:hover:border-blue-500 dark:hover:bg-blue-950/40'
                    }`}
                  >
                    <ClockIcon className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {preset.label}
                      </span>
                      <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {preset.detail}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <label
                htmlFor="lead-remind-at"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                <CalendarDaysIcon className="h-4 w-4" />
                Exact date &amp; time
              </label>
              <input
                id="lead-remind-at"
                type="datetime-local"
                value={remindAt}
                onChange={(event) => {
                  setRemindAt(event.target.value);
                  setSelectedPreset(null);
                  setError(null);
                }}
                min={toDateTimeLocal(new Date())}
                required
                data-dialog-autofocus
                className="block w-full rounded-lg border-slate-300 bg-white text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
              />
              {selectedTime && !Number.isNaN(selectedTime.getTime()) && (
                <p className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                  <span>
                    {new Intl.DateTimeFormat(undefined, {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    }).format(selectedTime)}
                  </span>
                  {hasValidFutureTime && (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold dark:bg-blue-950/60">
                      {formatDistanceToNow(selectedTime, { addSuffix: true })}
                    </span>
                  )}
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="lead-reminder-note"
                  className="text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  Callback note <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <span className="text-[10px] text-slate-500">{note.length}/1000</span>
              </div>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {QUICK_REMINDER_NOTES.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setNote((prev) => (prev.trim() ? `${prev.trim()} · ${chip}` : chip))
                    }
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
              <textarea
                id="lead-reminder-note"
                rows={3}
                value={note}
                maxLength={1000}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What should the next caller know? (Staff-only, never printed on invoices)"
                className="block w-full resize-none rounded-lg border-slate-300 bg-white text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-blue-500 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
              />
              {!isBulk && Boolean(note.trim()) && (
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={logToCallNotes}
                    onChange={(event) => setLogToCallNotes(event.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Also record this note in the lead&apos;s permanent Internal Call Log
                </label>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border-l-4 border-red-500 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800 dark:bg-red-950/40 dark:text-red-200"
              >
                {error}
              </div>
            )}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-950/50">
            <div>
              {!isBulk && existingReminder?.id && (
                <button
                  type="button"
                  onClick={() => void handleCancelReminder()}
                  disabled={isSaving}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-50 ${
                    confirmCancel
                      ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                      : 'border-red-200 bg-white text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950/40'
                  }`}
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                  {confirmCancel ? 'Click again to remove' : 'Remove reminder'}
                </button>
              )}
            </div>

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving || !hasValidFutureTime}
                className="inline-flex min-w-32 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus:ring-offset-slate-900"
              >
                <BellAlertIcon className="h-4 w-4" />
                {isSaving
                  ? 'Saving…'
                  : isBulk
                    ? `Schedule (${leadIds?.length})`
                    : existingReminder
                      ? 'Save new time'
                      : 'Set reminder'}
              </button>
            </div>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}
