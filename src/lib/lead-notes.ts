// src/lib/lead-notes.ts
//
// Helpers for working with lead notes without losing legacy csvData fields or
// mixing internal staff call notes onto customer-facing printed invoices.

export function asCsvRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

/**
 * Returns the customer/courier-facing delivery note (which flows to Order.notes
 * and prints on customer invoices). Reads `lead.notes` first and falls back to
 * `csvData.notes` / `csvData.customer_notes` so legacy records always display.
 */
export function extractDeliveryNote(lead: {
  notes?: string | null;
  csvData?: unknown;
}): string {
  if (typeof lead.notes === 'string' && lead.notes.trim()) {
    return lead.notes.trim();
  }
  const csv = asCsvRecord(lead.csvData);
  if (typeof csv.notes === 'string' && csv.notes.trim()) {
    return csv.notes.trim();
  }
  if (typeof csv.customer_notes === 'string' && csv.customer_notes.trim()) {
    return csv.customer_notes.trim();
  }
  return '';
}

/**
 * Returns the latest internal staff call note summary (never printed on invoices).
 */
export function extractInternalNote(lead: {
  internalNotes?: string | null;
}): string {
  return typeof lead.internalNotes === 'string' ? lead.internalNotes.trim() : '';
}

export function hasAnyLeadNote(lead: {
  notes?: string | null;
  internalNotes?: string | null;
  csvData?: unknown;
  _count?: { leadNotes?: number };
}): boolean {
  return Boolean(
    extractDeliveryNote(lead) ||
      extractInternalNote(lead) ||
      (lead._count?.leadNotes ?? 0) > 0,
  );
}

/**
 * Preserves every existing key in `existingCsvData` while applying updates and
 * keeping `csvData.notes` aligned with `Lead.notes`.
 */
export function mergeCsvDataWithNote(
  existingCsvData: unknown,
  updates: Record<string, unknown>,
  deliveryNote: string | null,
): Record<string, unknown> {
  const base = asCsvRecord(existingCsvData);
  return {
    ...base,
    ...updates,
    notes: deliveryNote ?? '',
  };
}
