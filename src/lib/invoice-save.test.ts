import { describe, expect, it } from 'vitest';
import {
  findOverlappingInvoice,
  INVOICE_PERIOD_OVERLAP_ERROR,
  isMissingRpc,
  isUniqueViolation,
  shouldAssignInvoiceNumberOnInsert,
} from '@/lib/invoice-save';

describe('findOverlappingInvoice', () => {
  const june = {
    id: 'inv-june',
    period_from: '2026-06-01',
    period_to: '2026-06-30',
  };
  const july = {
    id: 'inv-july',
    period_from: '2026-07-01',
    period_to: '2026-07-31',
  };

  it('does not treat overlap as the invoice to overwrite when an id is excluded', () => {
    expect(findOverlappingInvoice([june, july], '2026-06-10', '2026-06-20', 'inv-june')).toBeNull();
  });

  it('finds a different invoice that overlaps the edited period', () => {
    expect(findOverlappingInvoice([june, july], '2026-06-20', '2026-07-10', 'inv-july')?.id).toBe(
      'inv-june'
    );
  });

  it('finds overlap on create without using it as an update target', () => {
    expect(findOverlappingInvoice([june], '2026-06-15', '2026-06-18')?.id).toBe('inv-june');
    expect(INVOICE_PERIOD_OVERLAP_ERROR).toMatch(/persidengia/);
  });
});

describe('shouldAssignInvoiceNumberOnInsert', () => {
  it('assigns generated PIK numbers at insert time', () => {
    expect(shouldAssignInvoiceNumberOnInsert('PIK 3842')).toBe(true);
    expect(shouldAssignInvoiceNumberOnInsert('custom-12')).toBe(false);
  });
});

describe('postgres error helpers', () => {
  it('detects unique violations', () => {
    expect(isUniqueViolation({ code: '23505', message: 'duplicate key' })).toBe(true);
    expect(isUniqueViolation({ message: 'unique constraint "idx_invoices_invoice_number"' })).toBe(
      true
    );
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
  });

  it('detects a missing RPC', () => {
    expect(isMissingRpc({ code: 'PGRST202', message: 'save_combined_invoice' }, 'save_combined_invoice')).toBe(
      true
    );
    expect(isMissingRpc({ message: 'column does not exist' }, 'save_combined_invoice')).toBe(false);
  });
});
