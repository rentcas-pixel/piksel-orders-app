'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LockClosedIcon } from '@heroicons/react/24/outline';
import { createAgencyPlan } from '@/lib/agency-portal-api';

interface AgencyCreatePlanModalProps {
  agency: string;
  open: boolean;
  onClose: () => void;
}

/** „Naujas užsakymas“ agentūrai: tik ekranų planas, agentūra – iš paskyros. */
export function AgencyCreatePlanModal({ agency, open, onClose }: AgencyCreatePlanModalProps) {
  const [client, setClient] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setClient('');
    setError(null);
    setBusy(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const name = client.trim();
    if (!name) {
      setError('Įrašykite pavadinimą.');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createAgencyPlan(name);
      window.location.href = created.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepavyko sukurti užsakymo.');
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="agency-create-plan-title"
      onClick={onClose}
    >
      <form
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void handleSubmit(event)}
      >
        <h2 id="agency-create-plan-title" className="text-lg font-semibold text-gray-900 dark:text-white">
          Naujas užsakymas
        </h2>

        <label className="mt-4 block">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Pavadinimas</span>
          <input
            ref={inputRef}
            type="text"
            value={client}
            maxLength={120}
            onChange={(event) => setClient(event.target.value)}
            placeholder="Pvz. Vasaros kampanija"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
          />
        </label>

        <div className="mt-4">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Planas</span>
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-600 dark:bg-gray-900/50">
            <span className="rounded-md bg-white px-4 py-1.5 text-sm font-semibold text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white">
              Ekranai
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            Viadukų planą sudaro Piksel – parašykite mums.
          </p>
        </div>

        <div className="mt-4">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Agentūra</span>
          <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-900 dark:border-gray-600 dark:bg-gray-900/50 dark:text-white">
            {agency}
            <span className="inline-flex items-center gap-1 text-xs font-normal text-gray-500 dark:text-gray-400">
              <LockClosedIcon className="h-3.5 w-3.5" />
              jūsų agentūra
            </span>
          </div>
        </div>

        {error ? (
          <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            Atšaukti
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-60 dark:bg-white dark:text-gray-900"
          >
            {busy ? 'Kuriama…' : 'Išsaugoti ir tęsti'}
          </button>
        </div>
      </form>
    </div>
  );
}
