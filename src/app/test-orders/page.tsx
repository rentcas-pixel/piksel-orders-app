'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function TestOrdersRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const open = searchParams.get('open');
    router.replace(open ? `/?open=${encodeURIComponent(open)}` : '/');
  }, [router, searchParams]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-gray-500 dark:bg-gray-900 dark:text-gray-400">
      Atidaromi užsakymai…
    </div>
  );
}

/** Senas sandbox kelias. Užsakymai dabar yra pagrindiniame play sąraše. */
export default function TestOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-gray-500">
          Atidaromi užsakymai…
        </div>
      }
    >
      <TestOrdersRedirect />
    </Suspense>
  );
}
