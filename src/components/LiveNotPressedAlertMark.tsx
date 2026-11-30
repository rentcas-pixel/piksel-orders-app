import { ExclamationTriangleIcon } from '@heroicons/react/24/solid';

export function LiveNotPressedAlertMark() {
  return (
    <span
      className="inline-flex shrink-0 animate-pulse text-red-600"
      title="Klipai gauti, bet neišsiųsti į mūsų ekranus"
      role="img"
      aria-label="Klipai gauti, bet neišsiųsti į mūsų ekranus"
    >
      <ExclamationTriangleIcon className="h-4 w-4" aria-hidden />
    </span>
  );
}
