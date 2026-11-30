'use client';

import { useEffect } from 'react';

/** Skaičiuoklė be užsakymo grąžina į play užsakymus. */
export default function CalculatorNewPage() {
  useEffect(() => {
    window.location.replace('/');
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-600">
      Atidaromi užsakymai…
    </div>
  );
}
