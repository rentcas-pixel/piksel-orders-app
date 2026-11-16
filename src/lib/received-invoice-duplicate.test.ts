import { describe, expect, it } from 'vitest';
import {
  amountsCloseForDuplicate,
  areReceivedInvoiceDuplicates,
  buildReceivedInvoiceDuplicateKey,
  compareReceivedInvoiceNumbers,
  isSameReceivedInvoiceSeller,
  sameMonthSameAmountGroupSizes,
} from '@/lib/received-invoice-service';

describe('buildReceivedInvoiceDuplicateKey', () => {
  it('uses seller code and invoice number when the number exists', () => {
    expect(
      buildReceivedInvoiceDuplicateKey({
        seller_name: 'UAB Gijota',
        seller_company_code: '123456789',
        seller_vat_code: 'LT123',
        invoice_number: 'GIJ-01',
        invoice_date: '2024-08-23',
        total_amount: 242,
        currency: 'EUR',
      })
    ).toBe('code:123456789|nr:gij01');
  });

  it('falls back to seller, date and amount when OCR misses the invoice number', () => {
    expect(
      buildReceivedInvoiceDuplicateKey({
        seller_name: 'UAB "Gijota"',
        seller_company_code: null,
        seller_vat_code: null,
        invoice_number: null,
        invoice_date: '2024-08-23T00:00:00.000Z',
        total_amount: 242.0,
        currency: 'EUR',
      })
    ).toBe('name:uab "gijota"|date:2024-08-23|total:24200|cur:EUR');
  });

  it('does not treat two unnumbered invoices as the same without a date or amount', () => {
    expect(
      buildReceivedInvoiceDuplicateKey({
        seller_name: 'UAB Gijota',
        seller_company_code: '123',
        seller_vat_code: null,
        invoice_number: '  ',
        invoice_date: '',
        total_amount: 100,
        currency: 'EUR',
      })
    ).toBeNull();
  });
});

describe('isSameReceivedInvoiceSeller', () => {
  it('matches on company code before names', () => {
    expect(
      isSameReceivedInvoiceSeller(
        { seller_name: 'Gijota', seller_company_code: '111', seller_vat_code: null },
        { seller_name: 'UAB Gijota', seller_company_code: '111', seller_vat_code: null }
      )
    ).toBe(true);
  });

  it('matches seller names case-insensitively when codes are missing', () => {
    expect(
      isSameReceivedInvoiceSeller(
        { seller_name: 'UAB  Gijota', seller_company_code: null, seller_vat_code: null },
        { seller_name: 'uab gijota', seller_company_code: '', seller_vat_code: '' }
      )
    ).toBe(true);
  });
});

describe('amountsCloseForDuplicate', () => {
  it('allows a 2 cent OCR rounding difference', () => {
    expect(amountsCloseForDuplicate(121, 121.01)).toBe(true);
    expect(amountsCloseForDuplicate(121, 121.05)).toBe(false);
  });
});

describe('compareReceivedInvoiceNumbers', () => {
  it('treats Nr., dots and dashes as the same number', () => {
    expect(compareReceivedInvoiceNumbers('GIJO Nr. 0019581', 'GIJO 0019581')).toBe('same');
    expect(compareReceivedInvoiceNumbers('VII.10571', 'VII 10571')).toBe('same');
    expect(compareReceivedInvoiceNumbers('DOM Nr. 202610-06', 'DOM 202610-06')).toBe('same');
    expect(compareReceivedInvoiceNumbers('GIJO 0019580', 'GIJO 0019581')).toBe('different');
  });

  it('treats a bare long number as the same series only when the prefix is missing', () => {
    expect(compareReceivedInvoiceNumbers('002418', 'TNT Nr. 002418')).toBe('series-optional');
    expect(compareReceivedInvoiceNumbers('025', 'MV 025')).toBe('different');
  });
});

const seller = {
  seller_name: 'UAB Gijota',
  seller_company_code: '135684819',
  seller_vat_code: null,
  currency: 'EUR',
};

describe('areReceivedInvoiceDuplicates', () => {
  it('matches the same invoice when OCR keeps or drops Nr.', () => {
    expect(
      areReceivedInvoiceDuplicates(
        {
          ...seller,
          invoice_number: 'GIJO Nr. 0019581',
          invoice_date: '2026-10-26',
          amount: 8402.29,
          total_amount: 10166.77,
        },
        {
          ...seller,
          invoice_number: 'GIJO 0019581',
          invoice_date: '2026-10-26',
          amount: 8402.29,
          total_amount: 10166.77,
        }
      )
    ).toBe(true);
  });

  it('does not merge two different numbered invoices with the same amount', () => {
    expect(
      areReceivedInvoiceDuplicates(
        {
          ...seller,
          invoice_number: 'GIJO Nr. 0018983',
          invoice_date: '2026-02-18',
          amount: 319.41,
          total_amount: 386.49,
        },
        {
          ...seller,
          invoice_number: 'GIJO Nr. 0018994',
          invoice_date: '2026-02-18',
          amount: 319.41,
          total_amount: 386.49,
        }
      )
    ).toBe(false);
  });

  it('matches unnumbered copies of the same seller, date and total', () => {
    expect(
      areReceivedInvoiceDuplicates(
        {
          seller_name: 'Pakylam MB',
          seller_company_code: '305883596',
          seller_vat_code: null,
          invoice_number: null,
          invoice_date: '2026-10-28',
          amount: 4398,
          total_amount: 5321.58,
          currency: 'EUR',
        },
        {
          seller_name: 'Pakylam MB',
          seller_company_code: '305883596',
          seller_vat_code: null,
          invoice_number: ' ',
          invoice_date: '2026-10-28',
          amount: 4398,
          total_amount: 5321.58,
          currency: 'EUR',
        }
      )
    ).toBe(true);
  });

  it('keeps same-number invoices apart when the amount and date both disagree', () => {
    expect(
      areReceivedInvoiceDuplicates(
        {
          seller_name: 'Margarita Kapčiuvienė',
          seller_company_code: null,
          seller_vat_code: null,
          invoice_number: 'ES 000112',
          invoice_date: '2026-04-02',
          amount: 289.93,
          total_amount: 289.93,
          currency: 'EUR',
        },
        {
          seller_name: 'Margarita Kapčiuvienė',
          seller_company_code: null,
          seller_vat_code: null,
          invoice_number: 'ES Nr. 000112',
          invoice_date: '2026-06-04',
          amount: 238,
          total_amount: 238,
          currency: 'EUR',
        }
      )
    ).toBe(false);
  });
});

describe('sameMonthSameAmountGroupSizes', () => {
  it('flags every invoice from the same company in the same month with the same net amount', () => {
    const sizes = sameMonthSameAmountGroupSizes([
      {
        id: 'a',
        ...seller,
        invoice_number: 'GIJO 0018983',
        invoice_date: '2026-02-18',
        amount: 319.41,
        total_amount: 386.49,
      },
      {
        id: 'b',
        ...seller,
        invoice_number: 'GIJO 0018994',
        invoice_date: '2026-02-20',
        amount: 319.41,
        total_amount: 386.49,
      },
      {
        id: 'c',
        ...seller,
        invoice_number: 'GIJO 0019000',
        invoice_date: '2026-03-02',
        amount: 319.41,
        total_amount: 386.49,
      },
    ]);

    expect(sizes.get('a')).toBe(2);
    expect(sizes.get('b')).toBe(2);
    expect(sizes.has('c')).toBe(false);
  });
});
