-- Unikalus sąskaitos numeris + sujungtos sąskaitos išsaugojimas vienoje transakcijoje.

DO $$
DECLARE
  dup_numbers text;
BEGIN
  SELECT string_agg(invoice_number, ', ' ORDER BY invoice_number)
  INTO dup_numbers
  FROM (
    SELECT invoice_number
    FROM invoices
    GROUP BY invoice_number
    HAVING COUNT(*) > 1
  ) duplicates;

  IF dup_numbers IS NOT NULL THEN
    RAISE EXCEPTION
      'Negalima pridėti unikalaus invoice_number: rasti dublikatai: %',
      dup_numbers;
  END IF;
END $$;

DROP INDEX IF EXISTS idx_invoices_invoice_number;
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_invoice_number ON invoices (invoice_number);

CREATE OR REPLACE FUNCTION save_combined_invoice(
  p_existing_id uuid,
  p_invoice jsonb,
  p_lines jsonb
)
RETURNS invoices
LANGUAGE plpgsql
AS $$
DECLARE
  result invoices;
  invoice_id uuid;
BEGIN
  IF p_existing_id IS NOT NULL THEN
    UPDATE invoices SET
      order_id = p_invoice->>'order_id',
      invoice_number = p_invoice->>'invoice_number',
      amount = (p_invoice->>'amount')::numeric,
      vat_amount = (p_invoice->>'vat_amount')::numeric,
      total_amount = (p_invoice->>'total_amount')::numeric,
      invoice_date = (p_invoice->>'invoice_date')::date,
      due_date = (p_invoice->>'due_date')::date,
      buyer_name = p_invoice->>'buyer_name',
      buyer_company_code = NULLIF(p_invoice->>'buyer_company_code', ''),
      buyer_vat_code = NULLIF(p_invoice->>'buyer_vat_code', ''),
      buyer_address = NULLIF(p_invoice->>'buyer_address', ''),
      line_description = p_invoice->>'line_description',
      period_from = NULLIF(p_invoice->>'period_from', '')::date,
      period_to = NULLIF(p_invoice->>'period_to', '')::date,
      updated_at = NOW()
    WHERE id = p_existing_id
    RETURNING * INTO result;

    IF result.id IS NULL THEN
      RAISE EXCEPTION 'Sąskaita nerasta';
    END IF;

    DELETE FROM invoice_lines WHERE invoice_id = p_existing_id;
    invoice_id := p_existing_id;
  ELSE
    INSERT INTO invoices (
      order_id,
      invoice_number,
      amount,
      vat_amount,
      total_amount,
      invoice_date,
      due_date,
      buyer_name,
      buyer_company_code,
      buyer_vat_code,
      buyer_address,
      line_description,
      period_from,
      period_to,
      updated_at
    )
    VALUES (
      p_invoice->>'order_id',
      p_invoice->>'invoice_number',
      (p_invoice->>'amount')::numeric,
      (p_invoice->>'vat_amount')::numeric,
      (p_invoice->>'total_amount')::numeric,
      (p_invoice->>'invoice_date')::date,
      (p_invoice->>'due_date')::date,
      p_invoice->>'buyer_name',
      NULLIF(p_invoice->>'buyer_company_code', ''),
      NULLIF(p_invoice->>'buyer_vat_code', ''),
      NULLIF(p_invoice->>'buyer_address', ''),
      p_invoice->>'line_description',
      NULLIF(p_invoice->>'period_from', '')::date,
      NULLIF(p_invoice->>'period_to', '')::date,
      NOW()
    )
    RETURNING * INTO result;

    invoice_id := result.id;
  END IF;

  INSERT INTO invoice_lines (
    invoice_id,
    order_id,
    line_description,
    period_from,
    period_to,
    amount,
    sort_order
  )
  SELECT
    invoice_id,
    line->>'order_id',
    COALESCE(NULLIF(line->>'line_description', ''), '—'),
    NULLIF(line->>'period_from', '')::date,
    NULLIF(line->>'period_to', '')::date,
    COALESCE((line->>'amount')::numeric, 0),
    COALESCE((line->>'sort_order')::int, 0)
  FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) AS line;

  RETURN result;
END;
$$;

GRANT EXECUTE ON FUNCTION save_combined_invoice(uuid, jsonb, jsonb)
  TO anon, authenticated, service_role;
