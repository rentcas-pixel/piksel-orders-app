import { describe, expect, it } from 'vitest';
import { parseMistralDocumentAnnotation } from '@/lib/mistral-received-invoice-ocr';
import { extractionToReceivedInvoiceInput } from '@/lib/received-invoice-batch';
import { correctReceivedSellerFromPdfText } from '@/lib/received-invoice-seller-guard';

const VERCEL_PDF_TEXT = `
Invoice
Vercel Inc. (@vercel)
Invoice Number TKHTRVN-0012
Date of Issue August 15, 2026
Date Due August 15, 2026
From
Vercel Inc. (@vercel)
440 N. Barranca Ave #4133
Covina, California 91722
United States
support@vercel.com
Bill to
Videoarchitektai
J. Balčikonio g. 9
Vilnius, LT-08406
Lithuania
renatas@pikseli.lt
LT VAT: LT100011114017
$20.00 USD due August 15, 2026
VAT Code: LT5N000D
This transaction is subject to reverse charge under Article 196 of the EU VAT Directive.
Pro (Aug 15 - Sep 14, 2026)
Subtotal $20.00
Total $20.00 USD
Amount Due $20.00 USD
`;

describe('parseMistralDocumentAnnotation', () => {
  it('keeps USD reverse-charge totals without adding 21% VAT', () => {
    const parsed = parseMistralDocumentAnnotation({
      seller_name: 'Vercel Inc.',
      seller_company_code: '',
      seller_vat_code: '',
      seller_address: 'Covina, California',
      invoice_number: 'TKHTRVN-0012',
      invoice_date: '2026-08-15',
      due_date: '2026-08-15',
      amount: 20,
      vat_amount: 0,
      total_amount: 20,
      currency: 'USD',
      description: 'Pro',
    });

    expect(parsed?.seller_name).toBe('Vercel Inc.');
    expect(parsed?.amount).toBe(20);
    expect(parsed?.vat_amount).toBe(0);
    expect(parsed?.total_amount).toBe(20);
    expect(parsed?.currency).toBe('USD');
  });

  it('still parses when OCR leaves seller empty but has a total', () => {
    const parsed = parseMistralDocumentAnnotation({
      seller_name: '',
      seller_company_code: '',
      seller_vat_code: '',
      seller_address: '',
      invoice_number: 'TKHTRVN-0012',
      invoice_date: '2026-08-15',
      due_date: '2026-08-15',
      amount: 0,
      vat_amount: 0,
      total_amount: 20,
      currency: 'USD',
      description: 'Pro',
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.seller_name).toBe('');
    expect(parsed?.total_amount).toBe(20);
    expect(parsed?.vat_amount).toBe(0);
    expect(parsed?.currency).toBe('USD');
  });
});

const NORDIKA_PDF_TEXT = `
PVM SĄSKAITA FAKTŪRA
SERIJA NPS NR: 20260712
Data: 2026.07.31
Pardavėjas:                          Pirkėjas:
UAB "Nordika prekybos slėnis"        UAB "Videoarchitektai"
Vikingų g. 3, Vilnius LT-02182       J. Balčikonio g. 9
Įmonės k.: 303091887                 Įmonės k.: 304500899
PVM mok. kodas: LT100007859618       PVM mok. kodas: LT100011114017
Nuomos sutartis už liepos mėn.
Elektros energija
Suma be PVM: 231.47 EUR
PVM 21%: 48.61 EUR
Suma su PVM: 280.08 EUR
Sąskaitą išrašė: Veslava Juchevič
`;

const IV_PDF_TEXT = `
Sąskaita faktūra
Sąskaitą išrašė: Margarita Kapčiuvienė Individualios veiklos pažyma
Gavėjas: Margarita Kapčiuvienė
Mokėtojas: UAB Videoarchitektai
Adresas: Vilnius
Mokėtina suma 120,00 €
`;

describe('correctReceivedSellerFromPdfText', () => {
  it('recovers Vercel From/Bill to invoice when OCR used Videoarchitektai as seller', () => {
    const recovered = correctReceivedSellerFromPdfText(
      {
        seller_name: 'Videoarchitektai',
        seller_vat_code: 'LT100011114017',
        amount: 0,
        vat_amount: 0,
        total_amount: 0,
      },
      VERCEL_PDF_TEXT
    );

    expect(recovered.seller_name).toBe('Vercel Inc.');
    expect(recovered.invoice_number).toBe('TKHTRVN-0012');
    expect(recovered.invoice_date).toBe('2026-08-15');
    expect(recovered.amount).toBe(20);
    expect(recovered.vat_amount).toBe(0);
    expect(recovered.total_amount).toBe(20);
    expect(recovered.currency).toBe('USD');
  });

  it('recovers Vercel invoice when OCR returned no seller', () => {
    const recovered = correctReceivedSellerFromPdfText({ seller_name: '' }, VERCEL_PDF_TEXT);
    expect(recovered.seller_name).toBe('Vercel Inc.');
    expect(recovered.total_amount).toBe(20);
    expect(recovered.currency).toBe('USD');
  });

  it('replaces clerk name with Pardavėjas company on Lithuanian VAT invoices', () => {
    const recovered = correctReceivedSellerFromPdfText(
      { seller_name: 'Veslava Juchevič' },
      NORDIKA_PDF_TEXT
    );

    expect(recovered.seller_name).toBe('UAB "Nordika prekybos slėnis"');
    expect(recovered.seller_company_code).toBe('303091887');
    expect(recovered.seller_vat_code).toBe('LT100007859618');
    expect(recovered.seller_address).toMatch(/Vikingų g\. 3/i);
  });

  it('keeps individual-activity seller when there is no company Pardavėjas', () => {
    const recovered = correctReceivedSellerFromPdfText(
      { seller_name: 'Margarita Kapčiuvienė' },
      IV_PDF_TEXT
    );

    expect(recovered.seller_name).toBe('Margarita Kapčiuvienė');
  });

  it('recovers individual-activity seller when OCR used Videoarchitektai', () => {
    const recovered = correctReceivedSellerFromPdfText(
      { seller_name: 'Videoarchitektai', seller_company_code: '304500899' },
      IV_PDF_TEXT
    );

    expect(recovered.seller_name).toBe('Margarita Kapčiuvienė');
    expect(recovered.seller_company_code).toBeNull();
  });
});

describe('extractionToReceivedInvoiceInput', () => {
  it('saves Vercel as USD without Lithuanian VAT', () => {
    const input = extractionToReceivedInvoiceInput({
      seller_name: 'Vercel Inc.',
      invoice_number: 'TKHTRVN-0012',
      invoice_date: '2026-08-15',
      amount: 20,
      vat_amount: 0,
      total_amount: 20,
      currency: 'USD',
      description: 'Pro',
    });

    expect(input).not.toBeNull();
    expect(input?.currency).toBe('USD');
    expect(input?.amount).toBe(20);
    expect(input?.vat_amount).toBe(0);
    expect(input?.total_amount).toBe(20);
  });
});
