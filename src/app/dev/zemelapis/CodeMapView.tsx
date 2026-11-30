'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { moduleInfo } from '@/lib/code-map/classify';
import type { AnalysisReport, ModuleLink, RiskLevel } from '@/lib/code-map/types';
import { editorHref, formatWhen, lineLabel, rollupModules, shortSha, type ModuleRollup } from '@/lib/code-map/view-model';

type LoadState = 'loading' | 'ready' | 'error';
type StateFilter = 'visi' | 'changed' | 'possible' | 'none';

const STATE_LABEL: Record<ModuleRollup['state'], string> = {
  changed: 'Pakeista',
  possible: 'Galimas poveikis',
  none: 'Nepakeista',
};

const RISK_LABEL: Record<RiskLevel, string> = {
  aukšta: 'Aukšta',
  vidutinė: 'Vidutinė',
  žema: 'Žema',
  nežinoma: 'Nežinoma',
};

export function CodeMapView() {
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [load, setLoad] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const [base, setBase] = useState('main');
  const [worktree, setWorktree] = useState(true);
  const [from, setFrom] = useState('');
  const [query, setQuery] = useState('');
  const [risk, setRisk] = useState<RiskLevel | 'visos'>('visos');
  const [stateFilter, setStateFilter] = useState<StateFilter>('visi');
  const [projectId, setProjectId] = useState('visi');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fileId, setFileId] = useState<string | null>(null);
  const [linkText, setLinkText] = useState<{ title: string; body: string; target: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const loadReport = useCallback(async (refresh: boolean) => {
    setBusy(true);
    setError('');
    if (!report) setLoad('loading');
    const params = new URLSearchParams({ base, worktree: worktree ? '1' : '0' });
    try {
      const response = await fetch(`/api/dev/code-map?${params}`, { method: refresh ? 'POST' : 'GET' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Analizė nepavyko');
      setReport(body as AnalysisReport);
      setLoad('ready');
    } catch (cause) {
      setLoad('error');
      setError(cause instanceof Error ? cause.message : 'Analizė nepavyko');
    } finally {
      setBusy(false);
    }
  }, [base, worktree, report]);

  useEffect(() => {
    void loadReport(false);
    // Pirmas skaitymas. Bazę keičia mygtukas „Atnaujinti analizę“.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo(
    () => (report ? rollupModules(report, { from, query }) : []),
    [report, from, query]
  );
  const visible = rows.filter((row) => {
    if (projectId !== 'visi' && row.module.projectId !== projectId) return false;
    if (risk !== 'visos' && row.risk !== risk) return false;
    if (stateFilter !== 'visi' && row.state !== stateFilter) return false;
    return true;
  });
  const selected = visible.find((row) => row.module.id === selectedId) ?? rows.find((row) => row.module.id === selectedId) ?? null;

  async function runTests() {
    setTesting(true);
    try {
      const response = await fetch('/api/dev/code-map/tests', { method: 'POST' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Testų paleisti nepavyko');
      setReport((current) => (current ? { ...current, testRun: body } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Testų paleisti nepavyko');
    } finally {
      setTesting(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 text-gray-900">
      <header className="mb-5">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Kūrėjų įrankis · tik šis kompiuteris</p>
        <h1 className="mt-1 text-2xl font-semibold">Piksel Pocket — kodo žemėlapis</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-600">
          Čia matote, iš ko sudaryta programa, kuriuos failus palietė Git ir kuriuos kitus failus tas pakeitimas gali paliesti.
          Skaičiai paimti iš kodo ir Git. Pavyzdinio žemėlapio skaičiai nenaudojami.
        </p>
      </header>

      <Legend />

      <section className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3">
        <label className="text-sm">
          <span className="mb-1 block text-gray-500">Lyginti su</span>
          <input
            value={base}
            onChange={(event) => setBase(event.target.value)}
            list="code-map-commits"
            className="w-48 rounded-md border border-gray-300 px-2 py-1.5"
          />
        </label>
        <datalist id="code-map-commits">
          <option value="main" />
          {report?.projects.flatMap((project) =>
            project.commits.map((commit) => (
              <option key={`${project.id}-${commit.sha}`} value={commit.sha}>
                {project.title}: {commit.subject}
              </option>
            ))
          )}
        </datalist>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={worktree} onChange={(event) => setWorktree(event.target.checked)} />
          Įtraukti neišsaugotus pakeitimus
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-gray-500">Rodyti commit nuo</span>
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-md border border-gray-300 px-2 py-1.5" />
        </label>
        <button
          type="button"
          onClick={() => void loadReport(true)}
          disabled={busy}
          className="rounded-md bg-gray-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Skaitau…' : 'Atnaujinti analizę'}
        </button>
        <button
          type="button"
          onClick={() => void runTests()}
          disabled={testing || !report}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm disabled:opacity-50"
        >
          {testing ? 'Testuoju…' : 'Paleisti susijusius testus'}
        </button>
      </section>

      {report && (
        <p className="mt-2 text-xs text-gray-500">
          Paskutinė analizė: {formatWhen(report.generatedAt)}. Bazė „{report.baseRequest}“
          {report.includeWorktree ? ', su darbo kopija' : ''}. Datos filtras tik paslepia senesnius commit ekrane, Git duomenų nekeičia.
          {(report.baseRequest !== base || report.includeWorktree !== worktree) && ' Pasirinkimas dar neperskaitytas. Paspauskite „Atnaujinti analizę“.'}
        </p>
      )}

      {load === 'loading' && <p className="mt-8 text-sm text-gray-600">Skaitau failus ir Git. Tai trunka kelias sekundes ir nevyksta savaime pakartotinai.</p>}
      {load === 'error' && (
        <p className="mt-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          Analizė nepavyko: {error}
        </p>
      )}
      {error && load === 'ready' && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>
      )}

      {report && (
        <>
          <GitStatus projects={report.projects} />
          <Filters
            query={query}
            setQuery={setQuery}
            risk={risk}
            setRisk={setRisk}
            stateFilter={stateFilter}
            setStateFilter={setStateFilter}
            projectId={projectId}
            setProjectId={setProjectId}
            projects={report.projects.map((project) => ({ id: project.id, title: project.title }))}
          />
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
            <nav aria-label="Moduliai" className="space-y-1">
              {visible.length === 0 && <p className="text-sm text-gray-500">Pagal filtrą modulių nėra.</p>}
              {visible.map((row) => (
                <button
                  key={row.module.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(row.module.id);
                    setFileId(null);
                    setLinkText(null);
                  }}
                  className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${cardClass(row.state)} ${selectedId === row.module.id ? 'ring-2 ring-gray-900' : ''}`}
                >
                  <span className="font-medium">{row.module.title}</span>
                  <span className="mt-0.5 block text-xs text-gray-600">
                    {projectTitle(report, row.module.projectId)} · {STATE_LABEL[row.state]}
                    {row.changes.length > 0 ? ` · +${row.added} / −${row.deleted}` : ''}
                  </span>
                </button>
              ))}
            </nav>
            <section>
              {!selected && <Overview report={report} rows={visible} onOpen={(id) => setSelectedId(id)} />}
              {selected && (
                <ModuleDetail
                  report={report}
                  row={selected}
                  query={query}
                  fileId={fileId}
                  linkText={linkText}
                  onFile={setFileId}
                  onLink={setLinkText}
                  onOpenModule={(id) => {
                    setSelectedId(id);
                    setFileId(null);
                    setLinkText(null);
                  }}
                />
              )}
            </section>
          </div>
          <Limitations report={report} />
        </>
      )}
    </main>
  );
}

function Legend() {
  return (
    <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
      <li className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2">Patvirtintas pakeitimas — taip rodo Git.</li>
      <li className="rounded-lg border border-sky-400 bg-sky-50 px-3 py-2">Galimas poveikis — rastas importas arba API kelias. Tai ne gedimo įrodymas.</li>
      <li className="rounded-lg border border-dashed border-gray-400 px-3 py-2">Nežinoma — ryšio analizė nerado arba jis tik spėjamas pagal vardą.</li>
      <li className="rounded-lg border border-dashed border-violet-300 px-3 py-2">DI hipotezė — negeneruojama. Modelis čia nekviečiamas.</li>
    </ul>
  );
}

function GitStatus({ projects }: { projects: AnalysisReport['projects'] }) {
  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-3">
      {projects.map((project) => (
        <article key={project.id} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <h2 className="font-medium">{project.title}</h2>
          <p className="text-gray-600">
            {project.branch ? `Šaka ${project.branch}` : 'Šaka nežinoma'}
            {project.head ? ` · ${shortSha(project.head)}` : ''}
          </p>
          <p className={project.gitStatus === 'ok' ? 'text-gray-700' : 'text-amber-800'}>
            {project.compareLabel}
            {project.gitError ? <span className="block">{project.gitError}</span> : null}
          </p>
        </article>
      ))}
    </div>
  );
}

function Filters(props: {
  query: string;
  setQuery: (value: string) => void;
  risk: RiskLevel | 'visos';
  setRisk: (value: RiskLevel | 'visos') => void;
  stateFilter: StateFilter;
  setStateFilter: (value: StateFilter) => void;
  projectId: string;
  setProjectId: (value: string) => void;
  projects: Array<{ id: string; title: string }>;
}) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <input
        value={props.query}
        onChange={(event) => props.setQuery(event.target.value)}
        placeholder="Ieškoti modulio, failo ar funkcijos"
        className="min-w-64 flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
        aria-label="Paieška"
      />
      <select value={props.projectId} onChange={(event) => props.setProjectId(event.target.value)} className="rounded-md border border-gray-300 px-2 py-2 text-sm" aria-label="Projektas">
        <option value="visi">Visi projektai</option>
        {props.projects.map((project) => (
          <option key={project.id} value={project.id}>{project.title}</option>
        ))}
      </select>
      <select value={props.stateFilter} onChange={(event) => props.setStateFilter(event.target.value as StateFilter)} className="rounded-md border border-gray-300 px-2 py-2 text-sm" aria-label="Pokytis">
        <option value="visi">Visi pokyčiai</option>
        <option value="changed">Tik pakeisti</option>
        <option value="possible">Tik galimas poveikis</option>
        <option value="none">Be pažymėto poveikio</option>
      </select>
      <select value={props.risk} onChange={(event) => props.setRisk(event.target.value as RiskLevel | 'visos')} className="rounded-md border border-gray-300 px-2 py-2 text-sm" aria-label="Rizika">
        <option value="visos">Visa rizika</option>
        <option value="aukšta">Aukšta</option>
        <option value="vidutinė">Vidutinė</option>
        <option value="žema">Žema</option>
        <option value="nežinoma">Nežinoma</option>
      </select>
    </div>
  );
}

function Overview({ report, rows, onOpen }: { report: AnalysisReport; rows: ModuleRollup[]; onOpen: (id: string) => void }) {
  const changed = rows.filter((row) => row.state === 'changed');
  const possible = rows.filter((row) => row.state === 'possible');
  const outside = report.changes.filter((change) => !change.inMap);
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm leading-6">
        <p>
          Perskaityta {report.stats.fileCount} failų, iš jų {report.stats.parsedCount} analizuoti.
          Nepavyko perskaityti {report.stats.failedCount}. Nežinomų importų: {report.stats.unknownImportCount}.
          Be verslo skyriaus palikta {report.stats.unassignedFileCount} failų — jie grupėje „Nepriskirta“, o ne priskirti spėjimu.
        </p>
        <p className="mt-2">
          Pakeistų modulių: {changed.length}. Modulių su galimu poveikiu: {possible.length}.
          Pasirinkite modulį kairėje, kad matytumėte failus ir ryšius.
        </p>
      </div>
      {changed.length === 0 && (
        <p className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          Pagal šį filtrą patvirtintų pakeitimų nematyti. Jei Git palyginimas nepavyko, skaičiai apie eilutes nežinomi — tai nereiškia, kad programa saugi.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.filter((row) => row.state !== 'none').map((row) => (
          <button key={row.module.id} type="button" onClick={() => onOpen(row.module.id)} className={`rounded-xl border px-3 py-3 text-left ${cardClass(row.state)}`}>
            <span className="font-medium">{row.module.title}</span>
            <span className="mt-1 block text-xs text-gray-600">{row.module.summary}</span>
            <span className="mt-2 block text-xs">{STATE_LABEL[row.state]} · rizika {RISK_LABEL[row.risk].toLowerCase()}</span>
          </button>
        ))}
      </div>
      {outside.length > 0 && (
        <div className="rounded-xl border border-dashed border-gray-300 p-3 text-sm">
          <h2 className="font-medium">Kiti Git pakeitimai, ne moduliuose</h2>
          <ul className="mt-2 space-y-1">
            {outside.slice(0, 12).map((change) => (
              <li key={`${change.projectId}:${change.path}`}>{change.path} · {lineLabel(change)}</li>
            ))}
          </ul>
          {outside.length > 12 && <p className="mt-1 text-xs text-gray-500">Dar {outside.length - 12} failų.</p>}
        </div>
      )}
    </div>
  );
}

function ModuleDetail({
  report,
  row,
  query,
  fileId,
  linkText,
  onFile,
  onLink,
  onOpenModule,
}: {
  report: AnalysisReport;
  row: ModuleRollup;
  query: string;
  fileId: string | null;
  linkText: { title: string; body: string; target: string } | null;
  onFile: (id: string | null) => void;
  onLink: (link: { title: string; body: string; target: string } | null) => void;
  onOpenModule: (id: string) => void;
}) {
  const project = report.projects.find((item) => item.id === row.module.projectId);
  const titleHit = row.module.title.toLowerCase().includes(query.trim().toLowerCase());
  const files = !query.trim() || titleHit
    ? row.files
    : row.files.filter((file) => file.path.toLowerCase().includes(query.toLowerCase()) || file.functions.some((fn) => fn.name.toLowerCase().includes(query.toLowerCase())));
  const groups = groupFiles(files);
  const selectedFile = report.files.find((file) => file.id === fileId) ?? null;
  const selectedProject = report.projects.find((item) => item.id === selectedFile?.projectId) ?? project;
  const links = linksOf(report, row.module.id);
  const changedIds = new Set(row.changes.map((change) => change.fileId));
  const breaks = report.impacts.filter((impact) => changedIds.has(impact.changedFileId));
  const hitBy = report.impacts.filter((impact) => report.files.find((file) => file.id === impact.affectedFileId)?.moduleId === row.module.id && !changedIds.has(impact.changedFileId));

  return (
    <article className={`rounded-xl border p-4 ${cardClass(row.state)}`}>
      <p className="text-xs text-gray-500">{project?.title}</p>
      <h2 className="text-xl font-semibold">{row.module.title}</h2>
      <p className="mt-1 text-sm">{row.module.summary}</p>
      <p className="mt-1 text-xs text-gray-600">Pavadinimo šaltinis: {row.module.nameSource}</p>
      <p className="mt-3 text-sm">
        {STATE_LABEL[row.state]}. Rizika: {RISK_LABEL[row.risk].toLowerCase()}. {row.riskReason}
      </p>
      <p className="mt-1 text-sm text-gray-700">
        Failų: {row.files.length}. Funkcijų: {row.files.reduce((sum, file) => sum + file.functions.length, 0)}
        {row.files.some((file) => file.functionOverflow > 0) ? ' (sąrašas trumpinamas)' : ''}.
        {row.changes.length > 0 ? ` Eilutės ${row.unknownLines ? 'iš dalies nežinomos, suskaičiuota' : ''}: +${row.added} / −${row.deleted}.` : ' Šiame palyginime eilučių pokyčio nėra.'}
      </p>

      <Block title="Kas pasikeitė">
        {row.changes.length === 0 && <p>Git šiame modulyje pakeitimų nerodo.</p>}
        <ul className="space-y-2">
          {row.changes.map((change) => (
            <li key={change.fileId}>
              <button type="button" className="text-left underline" onClick={() => onFile(change.fileId)}>{change.path}</button>
              <span className="block text-xs text-gray-600">{statusLabel(change.status)} · {lineLabel(change)} · {change.latestDate ? formatWhen(change.latestDate) : 'darbo kopija arba data nežinoma'}</span>
              {change.commits[0] && <span className="block text-xs text-gray-600">{shortSha(change.commits[0].sha)} {change.commits[0].subject}</span>}
            </li>
          ))}
        </ul>
      </Block>

      <Block title="Su kuo susiję">
        <RelationList title="Naudoja tiesiogiai" links={links.uses} onLink={onLink} />
        <RelationList title="Jį naudoja tiesiogiai" links={links.usedBy} onLink={onLink} />
        <RelationList title="API kelias" links={links.api} onLink={onLink} />
        <RelationList title="Netiesiogiai, per vieną modulį" links={links.indirect} onLink={onLink} />
        <RelationList title="Nežinoma: sutampa lentelės vardas" links={links.unknown} onLink={onLink} />
        {links.uses.length + links.usedBy.length + links.api.length + links.indirect.length + links.unknown.length === 0 && (
          <p>Tiesioginių ryšių su kitais moduliais nerasta.</p>
        )}
      </Block>

      {linkText && (
        <div className="mt-3 rounded-lg border border-gray-300 bg-white p-3 text-sm">
          <p className="font-medium">{linkText.title}</p>
          <p className="mt-1 whitespace-pre-wrap text-gray-700">{linkText.body}</p>
          <button type="button" className="mt-2 underline" onClick={() => onOpenModule(linkText.target)}>Atidaryti susijusį modulį</button>
        </div>
      )}

      <Block title="Kas gali nustoti veikti">
        {breaks.length === 0 && hitBy.length === 0 && <p>Pagal rastus importus poveikio kitoms vietoms nėra. Tai nereiškia, kad pakeitimas saugus.</p>}
        {breaks.length > 0 && <ImpactList report={report} items={breaks} onFile={onFile} />}
        {hitBy.length > 0 && (
          <>
            <p className="mt-2">Šį modulį gali paliesti pakeitimas kitur:</p>
            <ImpactList report={report} items={hitBy} onFile={onFile} />
          </>
        )}
        {report.impactsTruncated && <p className="text-xs text-gray-500">Sąrašas sutrumpintas.</p>}
      </Block>

      <Block title="Testai">
        <Tests report={report} moduleId={row.module.id} />
      </Block>

      <Block title="Failai ir funkcijos">
        {files.length === 0 && <p>Pagal paiešką failų nėra.</p>}
        {groups.map((group) => (
          <div key={group.label} className="mt-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-gray-500">{group.label}</h3>
            <ul className="mt-1 space-y-1">
              {group.files.map((file) => (
                <li key={file.id}>
                  <button type="button" className="text-left underline" onClick={() => onFile(file.id)}>{file.path.split('/').pop()}</button>
                  {file.parseStatus !== 'parsed' && <span className="ml-2 text-xs text-gray-500">{file.parseNote || file.parseStatus}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Block>

      {selectedFile && selectedFile.moduleId !== row.module.id && (
        <p className="mt-3 text-sm">
          Šis failas priklauso moduliui „{moduleInfo(selectedFile.moduleId).title}“.{' '}
          <button type="button" className="underline" onClick={() => onOpenModule(selectedFile.moduleId)}>Atidaryti tą modulį</button>
        </p>
      )}
      {selectedFile && selectedProject && <FileCard report={report} fileId={selectedFile.id} root={selectedProject.root} onFile={onFile} />}
    </article>
  );
}

function FileCard({
  report,
  fileId,
  root,
  onFile,
}: {
  report: AnalysisReport;
  fileId: string;
  root: string;
  onFile: (id: string) => void;
}) {
  const file = report.files.find((item) => item.id === fileId);
  if (!file) return null;
  const change = report.changes.find((item) => item.fileId === file.id);
  const inbound = report.files.filter((item) => item.imports.some((imp) => imp.to === file.id));
  return (
    <div className="mt-4 rounded-lg border border-gray-300 bg-white p-3 text-sm">
      <h3 className="font-medium">{file.path}</h3>
      {file.parseNote && <p className="text-xs text-gray-600">{file.parseNote}</p>}
      {change && <p className="mt-1">{lineLabel(change)}</p>}
      <p className="mt-2">
        <a className="underline" href={editorHref(root, file.path, file.functions[0]?.line ?? 1)}>Atidaryti kode</a>
      </p>
      <h4 className="mt-3 text-xs uppercase tracking-wide text-gray-500">Funkcijos</h4>
      {file.functions.length === 0 && <p>Įvardintų funkcijų nerasta.</p>}
      <ul>
        {file.functions.map((fn) => (
          <li key={`${fn.name}-${fn.line}`}>
            <a className="underline" href={editorHref(root, file.path, fn.line)}>{fn.name}</a>
            <span className="text-xs text-gray-500"> · eilutė {fn.line}{fn.exported ? ' · eksportuota' : ''}</span>
          </li>
        ))}
      </ul>
      <h4 className="mt-3 text-xs uppercase tracking-wide text-gray-500">Ryšiai iš šio failo</h4>
      <ul className="space-y-1">
        {file.imports.filter((item) => !item.external).map((item, index) => (
          <li key={`${item.line}-${index}`}>
            {item.to ? (
              <button type="button" className="underline" onClick={() => onFile(item.to)}>{item.evidence}</button>
            ) : (
              <span>{item.evidence} · nežinoma</span>
            )}
          </li>
        ))}
        {file.imports.filter((item) => !item.external).length === 0 && <li>Vidinio importo nerasta.</li>}
      </ul>
      <h4 className="mt-3 text-xs uppercase tracking-wide text-gray-500">Kas naudoja šį failą</h4>
      <ul>
        {inbound.map((item) => (
          <li key={item.id}>
            <button type="button" className="underline" onClick={() => onFile(item.id)}>{item.path}</button>
          </li>
        ))}
        {inbound.length === 0 && <li>Kitų failų, kurie jį importuoja, nerasta.</li>}
      </ul>
      {file.tables.length > 0 && (
        <p className="mt-2 text-xs text-gray-600">Minimos lentelės: {file.tables.map((table) => table.name).join(', ')}. Vardo sutapimas nėra įrodytas ryšys.</p>
      )}
    </div>
  );
}

function Tests({ report, moduleId }: { report: AnalysisReport; moduleId: string }) {
  const mine = report.suggestedTests.filter((id) => {
    const file = report.files.find((item) => item.id === id);
    return file?.moduleId === moduleId || report.changes.some((change) => change.fileId.startsWith(id) && report.files.find((item) => item.id === change.fileId)?.moduleId === moduleId);
  });
  const related = report.suggestedTests.filter((id) => {
    const rel = id.slice(id.indexOf(':') + 1);
    return report.files.some((file) => file.moduleId === moduleId && (file.path === rel || file.id === id));
  });
  const shown = [...new Set([...mine, ...related])];
  return (
    <div>
      {shown.length === 0 && <p>Šiam moduliui šalia pakeistų failų testo failo nerasta.</p>}
      {shown.length > 0 && (
        <ul>{shown.map((id) => <li key={id}>{id.slice(id.indexOf(':') + 1)}</li>)}</ul>
      )}
      <p className="mt-2 text-xs text-gray-600">
        {report.testRun.ran
          ? `${report.testRun.note} ${report.testRun.at ? formatWhen(report.testRun.at) : ''}${report.testRun.exitCode !== null ? ` · kodas ${report.testRun.exitCode}` : ''}`
          : report.testRun.note}
      </p>
      {report.aiHypotheses.generated === false && <p className="mt-1 text-xs text-gray-600">DI hipotezė: {report.aiHypotheses.reason}</p>}
      {report.testRun.output && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-gray-900 p-2 text-xs text-gray-100">{report.testRun.output}</pre>}
    </div>
  );
}

function ImpactList({
  report,
  items,
  onFile,
}: {
  report: AnalysisReport;
  items: AnalysisReport['impacts'];
  onFile: (id: string) => void;
}) {
  return (
    <ul className="space-y-1">
      {items.slice(0, 20).map((item, index) => {
        const affected = report.files.find((file) => file.id === item.affectedFileId);
        return (
          <li key={`${item.changedFileId}-${item.affectedFileId}-${index}`}>
            <button type="button" className="underline" onClick={() => onFile(item.affectedFileId)}>
              {item.kind === 'direct' ? 'Tiesiogiai' : 'Netiesiogiai'}: {affected?.path ?? item.affectedFileId}
            </button>
            <span className="block text-xs text-gray-600">{item.evidence}</span>
          </li>
        );
      })}
    </ul>
  );
}

function RelationList({
  title,
  links,
  onLink,
}: {
  title: string;
  links: Array<{ link: ModuleLink; other: string; incoming: boolean }>;
  onLink: (value: { title: string; body: string; target: string }) => void;
}) {
  if (links.length === 0) return null;
  return (
    <div className="mt-2">
      <h3 className="text-xs uppercase tracking-wide text-gray-500">{title}</h3>
      <div className="mt-1 flex flex-wrap gap-2">
        {links.map(({ link, other }) => (
          <button
            key={`${link.kind}-${other}-${link.confidence}`}
            type="button"
            onClick={() =>
              onLink({
                title: `${moduleInfo(other).title} · ${link.confidence === 'static' ? 'rastas kode' : 'nežinoma'}`,
                body: link.evidence.join('\n'),
                target: other,
              })
            }
            className={`rounded-full border px-2 py-1 text-xs ${link.confidence === 'unknown' ? 'border-dashed border-gray-400' : 'border-gray-300 bg-white'}`}
          >
            {moduleInfo(other).title}
          </button>
        ))}
      </div>
    </div>
  );
}

function Limitations({ report }: { report: AnalysisReport }) {
  return (
    <section className="mt-8 text-sm text-gray-600">
      <h2 className="font-medium text-gray-800">Ko žemėlapis negarantuoja</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {report.limitations.map((item) => <li key={item}>{item}</li>)}
      </ul>
      <h2 className="mt-4 font-medium text-gray-800">Kas neįtraukta</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {report.notScanned.map((item) => <li key={item.path}>{item.path}: {item.reason}</li>)}
      </ul>
    </section>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-4 border-t border-gray-200 pt-3 text-sm">
      <h3 className="font-medium">{title}</h3>
      <div className="mt-1">{children}</div>
    </section>
  );
}

function statusLabel(status: string): string {
  if (status === 'added') return 'pridėtas šakoje';
  if (status === 'deleted') return 'ištrintas';
  if (status === 'renamed') return 'pervadintas';
  if (status === 'untracked') return 'naujas, dar neįrašytas į Git';
  return 'pakeistas';
}

function cardClass(state: ModuleRollup['state']): string {
  if (state === 'changed') return 'border-amber-400 bg-amber-50';
  if (state === 'possible') return 'border-sky-400 bg-sky-50';
  return 'border-gray-200 bg-white';
}

function projectTitle(report: AnalysisReport, projectId: string): string {
  return report.projects.find((project) => project.id === projectId)?.title ?? projectId;
}

function groupFiles(files: AnalysisReport['files']) {
  const map = new Map<string, AnalysisReport['files']>();
  for (const file of files) {
    const list = map.get(file.subsystemLabel) ?? [];
    list.push(file);
    map.set(file.subsystemLabel, list);
  }
  return [...map.entries()].map(([label, group]) => ({ label, files: group }));
}

function linksOf(report: AnalysisReport, moduleId: string) {
  const pack = (kind: ModuleLink['kind'], incomingOk: boolean) =>
    report.links
      .filter((link) => link.kind === kind && (link.from === moduleId || (incomingOk && link.to === moduleId)))
      .map((link) => ({
        link,
        other: link.from === moduleId ? link.to : link.from,
        incoming: link.to === moduleId && link.from !== moduleId,
      }));
  return {
    uses: report.links.filter((link) => link.kind === 'uses' && link.from === moduleId).map((link) => ({ link, other: link.to, incoming: false })),
    usedBy: report.links.filter((link) => link.kind === 'uses' && link.to === moduleId).map((link) => ({ link, other: link.from, incoming: true })),
    api: pack('api', true),
    indirect: pack('indirect', true),
    unknown: pack('shared-table', true),
  };
}
