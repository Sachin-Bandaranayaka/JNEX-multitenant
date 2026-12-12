import { describe, expect, it } from 'vitest';
import {
  extractDeliveryNote,
  extractInternalNote,
  hasAnyLeadNote,
  mergeCsvDataWithNote,
} from '../lead-notes';

describe('lead-notes helpers', () => {
  it('prefers Lead.notes and falls back to legacy csvData.notes / customer_notes', () => {
    expect(
      extractDeliveryNote({
        notes: '  Call before arriving  ',
        csvData: { notes: 'Older csv note' },
      }),
    ).toBe('Call before arriving');

    expect(
      extractDeliveryNote({
        notes: null,
        csvData: { notes: '  Near clock tower ' },
      }),
    ).toBe('Near clock tower');

    expect(
      extractDeliveryNote({
        notes: '   ',
        csvData: { customer_notes: 'Opposite school' },
      }),
    ).toBe('Opposite school');
  });

  it('keeps internal notes completely separate from invoice delivery notes', () => {
    const lead = {
      notes: 'Leave at front gate',
      internalNotes: '  Customer asked to call after payday  ',
      csvData: { notes: 'Leave at front gate' },
    };
    expect(extractDeliveryNote(lead)).toBe('Leave at front gate');
    expect(extractInternalNote(lead)).toBe('Customer asked to call after payday');
  });

  it('preserves all existing csvData fields when updating delivery notes', () => {
    const existing = {
      name: 'Kasun Perera',
      phone: '0771234567',
      custom_utm: 'fb_campaign_42',
      notes: 'Old note',
    };
    const merged = mergeCsvDataWithNote(existing, { city: 'Colombo' }, 'Ring bell twice');

    expect(merged).toEqual({
      name: 'Kasun Perera',
      phone: '0771234567',
      custom_utm: 'fb_campaign_42',
      city: 'Colombo',
      notes: 'Ring bell twice',
    });
  });

  it('detects when a lead has any delivery, internal, or historical note', () => {
    expect(hasAnyLeadNote({ notes: null, internalNotes: null, csvData: {} })).toBe(false);
    expect(hasAnyLeadNote({ notes: null, internalNotes: 'Spoke to spouse', csvData: {} })).toBe(true);
    expect(hasAnyLeadNote({ notes: null, internalNotes: null, csvData: {}, _count: { leadNotes: 2 } })).toBe(true);
  });
});
