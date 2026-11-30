import { shortOrderNumber } from '@/lib/short-order-number';

export function OrderNumber({ value }: { value: string | number | null | undefined }) {
  const full = String(value ?? '');
  const short = shortOrderNumber(value);
  const shown = short || full;
  return <span title={shown !== full ? full : undefined}>{shown}</span>;
}
