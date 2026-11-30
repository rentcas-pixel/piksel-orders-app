'use client';

import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { Bars2Icon } from '@heroicons/react/24/outline';
import { AppShell } from '@/components/AppShell';
import { useAppSession } from '@/hooks/useAppSession';
import {
  moveItem,
  partnerIdFromName,
  screenForSave,
  screenPriceTiers,
  type PlayCatalog,
  type PlayPartner,
  type PlayScreen,
} from '@/lib/play-catalog';
import {
  modalBtnDanger,
  modalBtnPrimary,
  modalBtnSecondary,
  portalCardClass,
  portalRowHoverClass,
  portalStickyThClass,
  portalStickyTheadClass,
  portalTableScrollClass,
  portalTdClass,
  portalToolbarClass,
} from '@/lib/portal-ui';

type Collection = 'screens' | 'partners' | 'agencies';

const COLLECTIONS: { id: Collection; label: string }[] = [
  { id: 'screens', label: 'Ekranai' },
  { id: 'partners', label: 'Partneriai' },
  { id: 'agencies', label: 'Agentūros' },
];

const SCREEN_TYPES = ['Video', 'Statinis', 'Viadukas'];

const inputClass =
  'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700';

function blankScreen(): PlayScreen {
  return {
    id: `s${Date.now().toString(36)}`,
    name: '',
    city: 'Vilnius',
    type: 'Video',
    dimensions: '',
    resolution: '',
    ots: 0,
    viaduct: false,
    owner: '',
    link: '',
    priority: 0,
    price: 0,
    price_by_avg_views_per_day: {},
    address: '',
    image: '',
    lat: null,
    lng: null,
    owexxCode: '',
  };
}

export function PlayCatalogAdmin() {
  const { session, loading: sessionLoading } = useAppSession();
  const [catalog, setCatalog] = useState<PlayCatalog | null>(null);
  const [collection, setCollection] = useState<Collection>('screens');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [screenDraft, setScreenDraft] = useState<PlayScreen | null>(null);
  const [partnerDraft, setPartnerDraft] = useState<PlayPartner | null>(null);
  const [agencyDraft, setAgencyDraft] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch('/api/play-catalog', { cache: 'no-store' });
    const body = (await response.json()) as { catalog?: PlayCatalog; error?: string };
    if (!response.ok || !body.catalog) {
      throw new Error(body.error || 'Nepavyko nuskaityti katalogo');
    }
    setCatalog(body.catalog);
  }, []);

  useEffect(() => {
    if (!session) return;
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Nepavyko nuskaityti katalogo');
    });
  }, [load, session]);

  const persist = useCallback(async (next: PlayCatalog, closeDrafts = true) => {
    setCatalog(next);
    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/play-catalog', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next),
      });
      const body = (await response.json()) as { catalog?: PlayCatalog; error?: string };
      if (!response.ok || !body.catalog) {
        throw new Error(body.error || 'Nepavyko išsaugoti');
      }
      setCatalog(body.catalog);
      if (closeDrafts) {
        setScreenDraft(null);
        setPartnerDraft(null);
        setAgencyDraft(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepavyko išsaugoti');
      void load().catch(() => undefined);
    } finally {
      setSaving(false);
    }
  }, [load]);

  const orderedScreens = useMemo(() => {
    return [...(catalog?.screens || [])].sort(
      (a, b) => b.priority - a.priority || a.name.localeCompare(b.name, 'lt')
    );
  }, [catalog]);

  const screens = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('lt-LT');
    return orderedScreens.filter((screen) => {
      if (!q) return true;
      return `${screen.name} ${screen.city} ${screen.owner}`.toLocaleLowerCase('lt-LT').includes(q);
    });
  }, [orderedScreens, query]);

  const partners = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('lt-LT');
    return (catalog?.partners || []).filter(
      (partner) => !q || partner.name.toLocaleLowerCase('lt-LT').includes(q)
    );
  }, [catalog, query]);

  const agencies = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('lt-LT');
    return (catalog?.agencies || []).filter(
      (name) => !q || name.toLocaleLowerCase('lt-LT').includes(q)
    );
  }, [catalog, query]);

  if (sessionLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 text-gray-600">
        Kraunama…
      </div>
    );
  }

  if (!session) {
    if (typeof window !== 'undefined') window.location.assign('/login');
    return null;
  }

  const saveScreen = () => {
    if (!catalog || !screenDraft) return;
    const name = screenDraft.name.trim();
    if (!name) {
      setError('Įrašykite pavadinimą');
      return;
    }
    const next = screenForSave({ ...screenDraft, name, city: screenDraft.city.trim() });
    const exists = catalog.screens.some((screen) => screen.id === next.id);
    const screensNext = exists
      ? catalog.screens.map((screen) => (screen.id === next.id ? next : screen))
      : [...catalog.screens, next];
    void persist({ ...catalog, screens: screensNext });
  };

  const deleteScreen = () => {
    if (!catalog || !screenDraft) return;
    if (!window.confirm(`Ištrinti „${screenDraft.name}“?`)) return;
    void persist({
      ...catalog,
      screens: catalog.screens.filter((screen) => screen.id !== screenDraft.id),
    });
  };

  const savePartner = () => {
    if (!catalog || !partnerDraft) return;
    const name = partnerDraft.name.trim();
    if (!name) {
      setError('Įrašykite pavadinimą');
      return;
    }
    const previous = catalog.partners.find((partner) => partner.id === partnerDraft.id);
    const duplicate = catalog.partners.some(
      (partner) => partner.id !== partnerDraft.id && partner.name.toLocaleLowerCase('lt-LT') === name.toLocaleLowerCase('lt-LT')
    );
    if (duplicate) {
      setError('Toks partneris jau yra');
      return;
    }
    const nextPartner = { id: partnerDraft.id || partnerIdFromName(name), name };
    const partnersNext = previous
      ? catalog.partners.map((partner) => (partner.id === previous.id ? nextPartner : partner))
      : [...catalog.partners, nextPartner];
    const screensNext = previous
      ? catalog.screens.map((screen) =>
          screen.owner === previous.name ? { ...screen, owner: name } : screen
        )
      : catalog.screens;
    void persist({ ...catalog, partners: partnersNext, screens: screensNext });
  };

  const deletePartner = () => {
    if (!catalog || !partnerDraft) return;
    const used = catalog.screens.filter((screen) => screen.owner === partnerDraft.name).length;
    if (used) {
      setError(`Partneris naudojamas ${used} ekranuose. Pirma pakeisk juos.`);
      return;
    }
    if (!window.confirm(`Ištrinti „${partnerDraft.name}“?`)) return;
    void persist({
      ...catalog,
      partners: catalog.partners.filter((partner) => partner.id !== partnerDraft.id),
    });
  };

  const saveAgency = () => {
    if (!catalog || agencyDraft == null) return;
    const name = agencyDraft.trim();
    if (!name) {
      setError('Įrašykite pavadinimą');
      return;
    }
    if (catalog.agencies.some((item) => item.toLocaleLowerCase('lt-LT') === name.toLocaleLowerCase('lt-LT'))) {
      setError('Tokia agentūra jau yra');
      return;
    }
    void persist({ ...catalog, agencies: [...catalog.agencies, name] });
  };

  const deleteAgency = (name: string) => {
    if (!catalog) return;
    if (!window.confirm(`Ištrinti „${name}“?`)) return;
    void persist({ ...catalog, agencies: catalog.agencies.filter((item) => item !== name) });
  };

  const finishDrag = () => {
    setDragId(null);
    setOverId(null);
  };

  const moveAgencies = (fromName: string, toName: string) => {
    if (!catalog || fromName === toName) return;
    const next = moveItem(catalog.agencies, catalog.agencies.indexOf(fromName), catalog.agencies.indexOf(toName));
    if (next) void persist({ ...catalog, agencies: next }, false);
  };

  const movePartners = (fromId: string, toId: string) => {
    if (!catalog || fromId === toId) return;
    const next = moveItem(
      catalog.partners,
      catalog.partners.findIndex((partner) => partner.id === fromId),
      catalog.partners.findIndex((partner) => partner.id === toId)
    );
    if (next) void persist({ ...catalog, partners: next }, false);
  };

  const moveScreens = (fromId: string, toId: string) => {
    if (!catalog || fromId === toId) return;
    const next = moveItem(
      orderedScreens,
      orderedScreens.findIndex((screen) => screen.id === fromId),
      orderedScreens.findIndex((screen) => screen.id === toId)
    );
    if (!next) return;
    void persist(
      {
        ...catalog,
        screens: next.map((screen, index) => ({ ...screen, priority: next.length - index })),
      },
      false
    );
  };

  const dropProps = (id: string, onMove: (from: string, to: string) => void) => ({
    onDragOver: (event: DragEvent<HTMLTableRowElement>) => {
      event.preventDefault();
      if (dragId && dragId !== id) setOverId(id);
    },
    onDrop: (event: DragEvent<HTMLTableRowElement>) => {
      event.preventDefault();
      const from = event.dataTransfer.getData('text/plain') || dragId || '';
      finishDrag();
      if (from) onMove(from, id);
    },
    className: `${portalRowHoverClass} ${overId === id ? 'bg-blue-50 dark:bg-blue-950/40' : ''}`,
  });

  return (
    <div className="play-vertical-grid min-h-screen bg-gray-50 dark:bg-gray-900">
      <AppShell onAddOrder={() => {}} userEmail={session.email}>
        <main className="container mx-auto px-4 py-6">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Katalogas</h1>
              <p className="mt-1 text-sm text-gray-500">
                Ekranai, partneriai ir agentūros. Eilę keiti pertempdamas už kairės rankenėlės.
              </p>
            </div>
            <button
              type="button"
              className={modalBtnPrimary}
              onClick={() => {
                setError(null);
                if (collection === 'screens') setScreenDraft(blankScreen());
                if (collection === 'partners') setPartnerDraft({ id: '', name: '' });
                if (collection === 'agencies') setAgencyDraft('');
              }}
            >
              Naujas įrašas
            </button>
          </div>

          {error ? (
            <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          <div className={portalCardClass}>
            <div className={portalToolbarClass}>
              <div className="flex flex-wrap gap-1">
                {COLLECTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`rounded-md px-3 py-1.5 text-sm ${
                      collection === item.id
                        ? 'bg-gray-900 font-medium text-white dark:bg-white dark:text-gray-900'
                        : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
                    }`}
                    onClick={() => {
                      setCollection(item.id);
                      setQuery('');
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ieškoti…"
                className="h-10 w-56 rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-600 dark:bg-gray-800"
              />
            </div>

            <div className={portalTableScrollClass}>
              {collection === 'screens' ? (
                <table className="min-w-full">
                  <thead className={portalStickyTheadClass}>
                    <tr>
                      <th className={portalStickyThClass} aria-hidden />
                      {['Pavadinimas', 'Miestas', 'Išmatavimai', 'Tipas', 'OTS', 'Partneris', 'Owexx'].map((label) => (
                        <th key={label} className={portalStickyThClass}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {screens.map((screen) => (
                      <tr
                        key={screen.id}
                        {...dropProps(screen.id, moveScreens)}
                        onClick={() => {
                          setError(null);
                          setScreenDraft(screen);
                        }}
                      >
                        <td className="w-10 px-2 py-3">
                          <DragHandle
                            id={screen.id}
                            onDragStart={setDragId}
                            onDragEnd={finishDrag}
                          />
                        </td>
                        <td className={`${portalTdClass} font-medium text-gray-900 dark:text-white`}>{screen.name}</td>
                        <td className={portalTdClass}>{screen.city}</td>
                        <td className={portalTdClass}>{screen.dimensions}</td>
                        <td className={portalTdClass}>{screen.type}</td>
                        <td className={portalTdClass}>{screen.ots}</td>
                        <td className={portalTdClass}>{screen.owner}</td>
                        <td className={portalTdClass}>{screen.owexxCode}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}

              {collection === 'partners' ? (
                <table className="min-w-full">
                  <thead className={portalStickyTheadClass}>
                    <tr>
                      <th className={portalStickyThClass} aria-hidden />
                      <th className={portalStickyThClass}>Pavadinimas</th>
                      <th className={portalStickyThClass}>Ekranai</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partners.map((partner) => (
                      <tr
                        key={partner.id}
                        {...dropProps(partner.id, movePartners)}
                        onClick={() => {
                          setError(null);
                          setPartnerDraft(partner);
                        }}
                      >
                        <td className="w-10 px-2 py-3">
                          <DragHandle
                            id={partner.id}
                            onDragStart={setDragId}
                            onDragEnd={finishDrag}
                          />
                        </td>
                        <td className={`${portalTdClass} font-medium text-gray-900 dark:text-white`}>{partner.name}</td>
                        <td className={portalTdClass}>
                          {(catalog?.screens || []).filter((screen) => screen.owner === partner.name).length}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}

              {collection === 'agencies' ? (
                <table className="min-w-full">
                  <thead className={portalStickyTheadClass}>
                    <tr>
                      <th className={portalStickyThClass} aria-hidden />
                      <th className={portalStickyThClass}>Pavadinimas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agencies.map((name) => (
                      <tr key={name} {...dropProps(name, moveAgencies)}>
                        <td className={`${portalTdClass} font-medium text-gray-900 dark:text-white`}>
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex items-center gap-2">
                              <DragHandle id={name} onDragStart={setDragId} onDragEnd={finishDrag} />
                              {name}
                            </span>
                            <button
                              type="button"
                              className="text-sm text-red-600 hover:underline"
                              onClick={() => deleteAgency(name)}
                            >
                              Ištrinti
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
          </div>
        </main>
      </AppShell>

      {screenDraft ? (
        <Editor
          title={catalog?.screens.some((screen) => screen.id === screenDraft.id) ? screenDraft.name || 'Ekranas' : 'Naujas ekranas'}
          saving={saving}
          onClose={() => setScreenDraft(null)}
          onSave={saveScreen}
          onDelete={catalog?.screens.some((screen) => screen.id === screenDraft.id) ? deleteScreen : undefined}
        >
          <Field label="Pavadinimas">
            <input className={inputClass} value={screenDraft.name} onChange={(e) => setScreenDraft({ ...screenDraft, name: e.target.value })} />
          </Field>
          <Field label="Miestas">
            <input className={inputClass} value={screenDraft.city} onChange={(e) => setScreenDraft({ ...screenDraft, city: e.target.value })} />
          </Field>
          {screenDraft.owexxCode ? (
            <Field label="Owexx kodas">
              <input className={inputClass} value={screenDraft.owexxCode} readOnly />
            </Field>
          ) : null}
          <Field label="Tipas">
            <select
              className={inputClass}
              value={screenDraft.type}
              onChange={(e) => setScreenDraft({ ...screenDraft, type: e.target.value, viaduct: e.target.value === 'Viadukas' })}
            >
              {SCREEN_TYPES.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Išmatavimai">
              <input className={inputClass} value={screenDraft.dimensions} placeholder="6 x 3" onChange={(e) => setScreenDraft({ ...screenDraft, dimensions: e.target.value })} />
            </Field>
            <Field label="Raiška">
              <input className={inputClass} value={screenDraft.resolution} placeholder="1152 x 576" onChange={(e) => setScreenDraft({ ...screenDraft, resolution: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="OTS">
              <input className={inputClass} type="number" value={screenDraft.ots} onChange={(e) => setScreenDraft({ ...screenDraft, ots: Number(e.target.value) })} />
            </Field>
            <Field label="Prioritetas">
              <input className={inputClass} type="number" value={screenDraft.priority} onChange={(e) => setScreenDraft({ ...screenDraft, priority: Number(e.target.value) })} />
            </Field>
          </div>
          <div>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Kaina</p>
            <p className="mt-0.5 text-xs text-gray-500">Klipo kaina pagal išdėstymą. Skaičiuoklė parenka vieną iš jų.</p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {screenPriceTiers(screenDraft.type === 'Viadukas' || screenDraft.viaduct).map((tier) => (
                <Field key={tier.key} label={tier.label}>
                  <input
                    className={inputClass}
                    type="number"
                    step="0.0001"
                    value={tierValue(screenDraft, tier.key)}
                    onChange={(event) => setScreenDraft(setTier(screenDraft, tier.key, event.target.value))}
                  />
                </Field>
              ))}
            </div>
          </div>
          <Field label="Partneris">
            <select className={inputClass} value={screenDraft.owner} onChange={(e) => setScreenDraft({ ...screenDraft, owner: e.target.value })}>
              <option value="">—</option>
              {(catalog?.partners || []).map((partner) => (
                <option key={partner.id} value={partner.name}>
                  {partner.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Adresas">
            <input className={inputClass} value={screenDraft.address} onChange={(e) => setScreenDraft({ ...screenDraft, address: e.target.value })} />
          </Field>
          <Field label="Nuoroda">
            <input className={inputClass} value={screenDraft.link} onChange={(e) => setScreenDraft({ ...screenDraft, link: e.target.value })} />
          </Field>
        </Editor>
      ) : null}

      {partnerDraft ? (
        <Editor
          title={partnerDraft.id ? partnerDraft.name || 'Partneris' : 'Naujas partneris'}
          saving={saving}
          onClose={() => setPartnerDraft(null)}
          onSave={savePartner}
          onDelete={partnerDraft.id ? deletePartner : undefined}
        >
          <Field label="Pavadinimas">
            <input className={inputClass} value={partnerDraft.name} onChange={(e) => setPartnerDraft({ ...partnerDraft, name: e.target.value })} autoFocus />
          </Field>
        </Editor>
      ) : null}

      {agencyDraft != null ? (
        <Editor title="Nauja agentūra" saving={saving} onClose={() => setAgencyDraft(null)} onSave={saveAgency}>
          <Field label="Pavadinimas">
            <input className={inputClass} value={agencyDraft} onChange={(e) => setAgencyDraft(e.target.value)} autoFocus />
          </Field>
        </Editor>
      ) : null}
    </div>
  );
}

function tierValue(screen: PlayScreen, key: string): number | '' {
  const value = screen.price_by_avg_views_per_day[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : '';
}

function setTier(screen: PlayScreen, key: string, raw: string): PlayScreen {
  const tiers = { ...screen.price_by_avg_views_per_day };
  if (raw.trim() === '') delete tiers[key];
  else tiers[key] = Number(raw);
  return {
    ...screen,
    price_by_avg_views_per_day: tiers,
    price: tiers['0'] ?? tiers['255'] ?? 0,
  };
}

function DragHandle({
  id,
  onDragStart,
  onDragEnd,
}: {
  id: string;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
}) {
  return (
    <button
      type="button"
      draggable
      aria-label="Pertempti"
      className="cursor-grab rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing dark:hover:bg-gray-700"
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDragStart={(event) => {
        event.stopPropagation();
        event.dataTransfer.setData('text/plain', id);
        event.dataTransfer.effectAllowed = 'move';
        onDragStart(id);
      }}
      onDragEnd={onDragEnd}
    >
      <Bars2Icon className="h-4 w-4" />
    </button>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
      {label}
      {children}
    </label>
  );
}

function Editor({
  title,
  saving,
  onClose,
  onSave,
  onDelete,
  children,
}: {
  title: string;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
  onDelete?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <form
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h2>
        <div className="mt-4 space-y-3">{children}</div>
        <div className="mt-5 flex items-center justify-between gap-2">
          {onDelete ? (
            <button type="button" className={modalBtnDanger} onClick={onDelete} disabled={saving}>
              Ištrinti
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className={modalBtnSecondary} onClick={onClose}>
              Atšaukti
            </button>
            <button type="submit" className={modalBtnPrimary} disabled={saving}>
              {saving ? 'Saugoma…' : 'Išsaugoti'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
