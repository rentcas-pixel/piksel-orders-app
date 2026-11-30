import { PIKSEL_SELLER } from '@/lib/invoice-utils';
import type { MistralReceivedInvoiceExtraction } from '@/lib/mistral-received-invoice-ocr';

const MONTH_NAMES_LT: Record<string, string> = {
  sausio: '01',
  vasario: '02',
  kovo: '03',
  balandžio: '04',
  gegužės: '05',
  birželio: '06',
  liepos: '07',
  rugpjūčio: '08',
  rugsėjo: '09',
  spalio: '10',
  lapkričio: '11',
  gruodžio: '12',
};

function cleanLine(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/\u0000/g, '').trim();
}

function parseMoney(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = value.replace(/\s/g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  const number = parseFloat(normalized);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
}

function parseLtLongDate(text: string): string | null {
  const match = text.match(
    /(\d{4})\s*m\.\s*(sausio|vasario|kovo|balandžio|gegužės|birželio|liepos|rugpjūčio|rugsėjo|spalio|lapkričio|gruodžio)\s+(\d{1,2})\s*d/i
  );
  if (!match) return null;
  const [, year, monthName, day] = match;
  const month = MONTH_NAMES_LT[monthName.toLowerCase()];
  if (!month) return null;
  return `${year}-${month}-${day.padStart(2, '0')}`;
}

export function isOwnCompanyAsReceivedSeller(
  extraction: Pick<
    MistralReceivedInvoiceExtraction,
    'seller_name' | 'seller_company_code' | 'seller_vat_code'
  >
): boolean {
  const name = (extraction.seller_name || '').toLowerCase();
  if (/videoarchitekt/i.test(name) || /piksel/i.test(name)) return true;

  const code = extraction.seller_company_code?.trim();
  if (code && code === PIKSEL_SELLER.companyCode) return true;

  const vat = extraction.seller_vat_code?.trim().toUpperCase();
  if (vat && vat === PIKSEL_SELLER.vatCode.toUpperCase()) return true;

  return false;
}

const LEGAL_FORM_RE = /UAB|MB|AB|IĮ|II|VšĮ|VŠĮ|VSI|VĮ|KŪB|TŪB/i;

type LtCompanySeller = {
  name: string;
  companyCode: string | null;
  vatCode: string | null;
  address: string | null;
};

function normalizeCompanyName(value: string): string {
  return value.replace(/[„“]/g, '"').replace(/\s+/g, ' ').trim();
}

function coreCompanyName(value: string): string {
  return normalizeCompanyName(value)
    .toLowerCase()
    .replace(/["']/g, '')
    .replace(/\b(uab|mb|ab|iį|ii|všį|vsi|vį|kūb|tūb)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesReferToSameCompany(a: string, b: string): boolean {
  const left = coreCompanyName(a);
  const right = coreCompanyName(b);
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

function looksLikePersonName(name: string): boolean {
  const cleaned = name.replace(/["„“]/g, '').trim();
  if (!cleaned || LEGAL_FORM_RE.test(cleaned) || /\d/.test(cleaned)) return false;
  const words = cleaned.split(/\s+/);
  if (words.length < 2 || words.length > 4) return false;
  return words.every((word) => /^[\p{L}][\p{L}'-]*$/u.test(word));
}

function extractClerkName(blob: string): string | null {
  const raw =
    blob.match(/Sąskaitą\s+išrašė:\s*([^\n]+)/i)?.[1]?.trim() ||
    blob.match(/Saskaita\s+israse:\s*([^\n]+)/i)?.[1]?.trim() ||
    null;
  if (!raw) return null;
  return raw.replace(/\s+Individualios.*$/i, '').trim();
}

function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of names) {
    const key = coreCompanyName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

function extractLegalEntityNames(text: string): string[] {
  const quoted = [
    ...text.matchAll(/(?:UAB|MB|AB|IĮ|II|VšĮ|VŠĮ|VSI|VĮ|KŪB|TŪB)\s*["„'][^"“']+["“']/gi),
  ].map((match) => normalizeCompanyName(match[0]));
  if (quoted.length > 0) return uniqueNames(quoted);

  const unquoted = [
    ...text.matchAll(
      /(?:UAB|MB|AB|IĮ|II|VšĮ|VŠĮ|VSI|VĮ|KŪB|TŪB)\s+[A-ZĄČĘĖĮŠŲŪŽ][\p{L}0-9 .&/-]{2,80}/giu
    ),
  ].map((match) => normalizeCompanyName(match[0].replace(/\s+(Įmonės|Imones|PVM|Adresas).*$/i, '')));
  return uniqueNames(unquoted);
}

function extractCompanyCode(block: string): string | null {
  const codes = [...block.matchAll(/\b(\d{9})\b/g)].map((match) => match[1]);
  return codes.find((code) => code !== PIKSEL_SELLER.companyCode) ?? null;
}

function extractVatCode(block: string): string | null {
  const vats = [...block.matchAll(/\b(LT\d{8,12})\b/gi)].map((match) => match[1].toUpperCase());
  return vats.find((vat) => vat !== PIKSEL_SELLER.vatCode.toUpperCase()) ?? null;
}

function extractSellerAddress(block: string): string | null {
  const labeled = block.match(/Adresas:\s*([^\n]+)/i)?.[1]?.trim();
  if (labeled && !isOwnCompanyAsReceivedSeller({ seller_name: labeled })) {
    return labeled.split(/\s{2,}|\s+Pirk[eė]jas/i)[0]?.trim() || labeled;
  }
  const street = block.match(/([^\n]*\bg\.\s*\d+[^\n]*)/i)?.[1]?.trim();
  if (!street) return null;
  return street.split(/\s{2,}|\s+UAB\b|\s+Pirk[eė]jas/i)[0]?.trim() || street;
}

function extractLtCompanySeller(blob: string): LtCompanySeller | null {
  const start = blob.search(/Pardav[eė]jas\s*:/i);
  if (start < 0) return null;

  const rest = blob.slice(start);
  const buyerAt = rest.search(/Pirk[eė]jas\s*:/i);
  const untilBuyer = buyerAt > 0 ? rest.slice(0, buyerAt) : '';
  const block =
    untilBuyer && extractLegalEntityNames(untilBuyer).length > 0
      ? untilBuyer
      : rest.slice(0, 1500);

  const names = extractLegalEntityNames(block).filter(
    (name) => !isOwnCompanyAsReceivedSeller({ seller_name: name })
  );
  const name = names[0];
  if (!name) return null;

  return {
    name,
    companyCode: extractCompanyCode(block),
    vatCode: extractVatCode(block),
    address: extractSellerAddress(block),
  };
}

function shouldReplaceSellerWithCompany(
  extraction: MistralReceivedInvoiceExtraction,
  company: LtCompanySeller,
  clerkName: string | null
): boolean {
  const current = extraction.seller_name?.trim();
  if (!current) return true;
  if (namesReferToSameCompany(current, company.name)) return false;
  if (isOwnCompanyAsReceivedSeller(extraction)) return true;
  if (clerkName && coreCompanyName(current) === coreCompanyName(clerkName)) return true;
  return looksLikePersonName(current);
}

function applyCompanySeller(
  extraction: MistralReceivedInvoiceExtraction,
  company: LtCompanySeller
): MistralReceivedInvoiceExtraction {
  return {
    ...extraction,
    seller_name: company.name,
    seller_company_code: company.companyCode,
    seller_vat_code: company.vatCode,
    seller_address: company.address || extraction.seller_address || null,
  };
}

const EN_MONTHS: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

function parseEnLongDate(text: string): string | null {
  const match = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i
  );
  if (!match) return null;
  const month = EN_MONTHS[match[1].toLowerCase()];
  if (!month) return null;
  return `${match[3]}-${month}-${match[2].padStart(2, '0')}`;
}

function looksLikeEnglishSaasInvoice(blob: string): boolean {
  const hasFromBillTo = /\bFrom\b/i.test(blob) && /\bBill\s*to\b/i.test(blob);
  const hasUsd = /\$\s*\d/.test(blob) && /\bUSD\b/i.test(blob);
  const knownIssuer = /\b(Vercel Inc|GitHub,? Inc|OpenAI|Stripe)/i.test(blob);
  return hasFromBillTo || hasUsd || knownIssuer;
}

function extractEnglishIssuer(blob: string): string | null {
  const fromLine =
    blob.match(/\bFrom:\s*([^\n]+)/i)?.[1]?.trim() ||
    blob.match(/\bFrom\s*\n\s*([^\n]+)/i)?.[1]?.trim() ||
    null;

  const cleanedFrom = fromLine
    ?.replace(/\s*\(@[^)]+\)\s*$/g, '')
    .replace(/\s+support@.*$/i, '')
    .trim();

  if (
    cleanedFrom &&
    !/^bill\s*to\b/i.test(cleanedFrom) &&
    !isOwnCompanyAsReceivedSeller({ seller_name: cleanedFrom })
  ) {
    return cleanedFrom;
  }

  const known = blob.match(/\b(Vercel Inc\.?|GitHub,? Inc\.?|OpenAI,?\s*Inc\.?|Stripe,? Inc\.?)/i)?.[1];
  return known ? known.replace(/,\s*$/, '').trim() : null;
}

function extractUsdAmount(blob: string): number | null {
  const match =
    blob.match(/Amount\s+Due[^\n$]*\$\s*([\d,]+(?:\.\d{2})?)\s*USD/i) ||
    blob.match(/\$\s*([\d,]+(?:\.\d{2})?)\s*USD/i) ||
    blob.match(/Total[^\n$]*\$\s*([\d,]+(?:\.\d{2})?)/i);
  return parseMoney(match?.[1]?.replace(/,/g, ''));
}

function recoverEnglishSaasInvoice(
  extraction: MistralReceivedInvoiceExtraction,
  blob: string
): MistralReceivedInvoiceExtraction | null {
  if (!looksLikeEnglishSaasInvoice(blob)) return null;

  const issuer = extractEnglishIssuer(blob);
  const usdAmount = extractUsdAmount(blob);
  const invoiceNumber =
    blob.match(/Invoice\s*Number[:\s]+([A-Z0-9-]+)/i)?.[1]?.trim() || extraction.invoice_number;
  const invoiceDate = parseEnLongDate(blob) || extraction.invoice_date;
  const dueDate =
    blob.match(/Date\s+Due[:\s]+([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i)?.[1] ||
    null;
  const parsedDue = dueDate ? parseEnLongDate(dueDate) : extraction.due_date;

  const needsSeller =
    !extraction.seller_name?.trim() || isOwnCompanyAsReceivedSeller(extraction);
  if (needsSeller && !issuer) return null;

  const amount = usdAmount ?? extraction.amount;
  const total = usdAmount ?? extraction.total_amount ?? amount;
  const address =
    blob.match(/From[:\s]*\n+\s*[^\n]+\n\s*([^\n]+(?:\n[^\n]+){0,3})/i)?.[1]?.split('\n')[0]?.trim() ||
    extraction.seller_address;

  return {
    ...extraction,
    seller_name: needsSeller && issuer ? issuer : extraction.seller_name,
    seller_company_code: needsSeller ? null : extraction.seller_company_code,
    seller_vat_code: needsSeller ? null : extraction.seller_vat_code,
    seller_address: address,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    due_date: parsedDue,
    amount,
    vat_amount: 0,
    total_amount: total,
    currency: usdAmount ? 'USD' : extraction.currency || (/\bUSD\b/i.test(blob) ? 'USD' : extraction.currency),
  };
}

/**
 * When OCR mistakes Videoarchitektai (mokėtojas) for the seller, recover from PDF text.
 * Also recovers English Stripe/Vercel invoices (From / Bill to / USD)
 * and Lithuanian company invoices where OCR took the clerk ("Sąskaitą išrašė") instead of Pardavėjas.
 */
export function correctReceivedSellerFromPdfText(
  extraction: MistralReceivedInvoiceExtraction,
  text: string
): MistralReceivedInvoiceExtraction {
  const normalized = text.replace(/\r/g, '\n');
  const lines = normalized.split('\n').map(cleanLine).filter(Boolean);
  const blob = lines.join('\n');

  const english = recoverEnglishSaasInvoice(extraction, blob);
  if (english) return english;

  const clerkName = extractClerkName(blob);
  const company = extractLtCompanySeller(blob);
  if (company) {
    if (shouldReplaceSellerWithCompany(extraction, company, clerkName)) {
      return applyCompanySeller(extraction, company);
    }
    if (namesReferToSameCompany(extraction.seller_name, company.name)) {
      return {
        ...extraction,
        seller_company_code: extraction.seller_company_code?.trim() || company.companyCode,
        seller_vat_code: extraction.seller_vat_code?.trim() || company.vatCode,
        seller_address: extraction.seller_address?.trim() || company.address,
      };
    }
  }

  if (!isOwnCompanyAsReceivedSeller(extraction) && extraction.seller_name?.trim()) {
    return extraction;
  }

  const issuedBy =
    blob.match(/Sąskaitą\s+išrašė:\s*([^\n]+)/i)?.[1]?.trim() ||
    blob.match(/Gavėjas:\s*([^\n]+?)(?:\s{2,}|\s+Mokėtojas:|$)/i)?.[1]?.trim() ||
    null;

  if (!issuedBy || isOwnCompanyAsReceivedSeller({ seller_name: issuedBy })) {
    return extraction;
  }

  const address =
    blob.match(
      /Gavėjas:[\s\S]*?Adresas:\s*([^\n]+?)(?:\s{2,}|\s+Adresas:|\s+a\/k:|\s+Bankas:|$)/i
    )?.[1]?.trim() || null;

  const invoiceNumber =
    blob.match(/Serija\s+(ES\s+Nr\.\s*\d+)/i)?.[1]?.replace(/\s+/g, ' ').trim() ||
    blob.match(/\b(ES\s*(?:Nr\.?\s*)?\d{3,})\b/i)?.[1]?.replace(/\s+/g, ' ').trim() ||
    extraction.invoice_number;

  const invoiceDate = parseLtLongDate(blob) || extraction.invoice_date;

  const totalMatch =
    blob.match(/Mokėtina\s+suma[^\d]*(\d+[.,]\d{2}|\d+)\s*€?/i) ||
    blob.match(/Viso:\s*[^\d]*(\d+[.,]\d{2}|\d+)\s*€?/i);
  const total = parseMoney(totalMatch?.[1]) ?? extraction.total_amount;

  // Individual activity invoices are usually without VAT.
  const hasVatLine = /PVM\s*(?:suma|%\s*\d)/i.test(blob) && !/be\s+PVM/i.test(blob);
  const amount = total;
  const vat_amount = hasVatLine ? extraction.vat_amount : 0;
  const total_amount = total;

  return {
    ...extraction,
    seller_name: issuedBy.replace(/\s+Individualios.*$/i, '').trim(),
    seller_company_code: null,
    seller_vat_code: null,
    seller_address: address,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    amount,
    vat_amount,
    total_amount,
  };
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text || '';
  } finally {
    await parser.destroy();
  }
}

export async function guardReceivedInvoiceSeller(
  extraction: MistralReceivedInvoiceExtraction,
  buffer: Buffer,
  mimeType: string
): Promise<MistralReceivedInvoiceExtraction> {
  if (mimeType !== 'application/pdf') return extraction;

  try {
    const text = await extractPdfText(buffer);
    return correctReceivedSellerFromPdfText(extraction, text);
  } catch (error) {
    console.warn('Received invoice seller guard failed:', error);
    return extraction;
  }
}

const EMPTY_EXTRACTION: MistralReceivedInvoiceExtraction = { seller_name: '' };

export async function recoverReceivedInvoiceFromPdf(
  buffer: Buffer
): Promise<MistralReceivedInvoiceExtraction | null> {
  try {
    const text = await extractPdfText(buffer);
    const recovered = correctReceivedSellerFromPdfText(EMPTY_EXTRACTION, text);
    if (!recovered.seller_name?.trim()) return null;
    const amount = recovered.amount ?? 0;
    const total = recovered.total_amount ?? 0;
    if (amount <= 0 && total <= 0) return null;
    return recovered;
  } catch (error) {
    console.warn('Received invoice PDF recovery failed:', error);
    return null;
  }
}
