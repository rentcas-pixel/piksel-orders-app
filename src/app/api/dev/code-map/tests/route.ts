import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { isLocalDevHost } from '@/lib/code-map/access';
import { resolvePocketRoot } from '@/lib/code-map/analyze';
import { getCodeMapCache, setCodeMapCache } from '@/lib/code-map/cache';
import { redactEvidence } from '@/lib/code-map/redact';
import type { TestRun } from '@/lib/code-map/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function run(command: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { cwd, timeout: 120_000, maxBuffer: 4_000_000 }, (error, stdout, stderr) => {
      const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : 1) : 0;
      resolve({ code, output: `${stdout ?? ''}\n${stderr ?? ''}` });
    });
  });
}

function cleanOutput(text: string): string {
  const lines = text.split('\n').map((line) => redactEvidence(line)).filter((line) => line && line !== '/* reikšmė paslėpta */');
  const joined = lines.join('\n');
  return joined.length > 12_000 ? `${joined.slice(0, 12_000)}\n… sutrumpinta` : joined;
}

export async function POST(request: NextRequest) {
  if (!isLocalDevHost(request.headers.get('host'))) {
    return NextResponse.json({ error: 'Kodo žemėlapis veikia tik lokaliai.' }, { status: 404 });
  }
  const cached = getCodeMapCache();
  if (!cached) {
    return NextResponse.json({ error: 'Pirma paleiskite analizę.' }, { status: 400 });
  }

  const pocket = resolvePocketRoot();
  const allowed = cached.report.suggestedTests.filter((id) => {
    const rel = id.split(':').slice(1).join(':');
    return !rel.includes('..') && /\.test\.(tsx?|jsx?)$/.test(rel);
  });
  const byProject = new Map<string, string[]>();
  for (const id of allowed) {
    const projectId = id.slice(0, id.indexOf(':'));
    const rel = id.slice(projectId.length + 1);
    const list = byProject.get(projectId) ?? [];
    list.push(rel);
    byProject.set(projectId, list);
  }

  if (allowed.length === 0) {
    const testRun: TestRun = {
      ran: true,
      at: new Date().toISOString(),
      exitCode: null,
      files: [],
      output: '',
      note: 'Susijusių testų failų nerasta. Tai nereiškia, kad visoje programoje testų nėra — tik kad šie pakeisti failai neturi šalia gulinčio testo, kurį analizė mato.',
    };
    cached.report.testRun = testRun;
    setCodeMapCache(cached.report);
    return NextResponse.json(testRun);
  }

  const chunks: string[] = [];
  let exitCode = 0;
  const ranFiles: string[] = [];

  const orders = (byProject.get('orders-app') ?? []).filter((rel) => fs.existsSync(path.join(pocket, 'piksel-orders-app', rel)));
  if (orders.length) {
    const vitest = path.join(pocket, 'piksel-orders-app', 'node_modules', 'vitest', 'vitest.mjs');
    const result = await run(process.execPath, [vitest, 'run', ...orders], path.join(pocket, 'piksel-orders-app'));
    exitCode = exitCode || result.code;
    ranFiles.push(...orders.map((rel) => `orders-app:${rel}`));
    chunks.push(`Užsakymų programa (vitest)\n${cleanOutput(result.output)}`);
  }

  for (const [projectId, dir] of [
    ['player', 'piksel-player'],
    ['api-server', 'piksel-api-server'],
  ] as const) {
    const files = (byProject.get(projectId) ?? []).filter((rel) => fs.existsSync(path.join(pocket, dir, rel)));
    if (!files.length) continue;
    const result = await run(process.execPath, ['--test', ...files], path.join(pocket, dir));
    exitCode = exitCode || result.code;
    ranFiles.push(...files.map((rel) => `${projectId}:${rel}`));
    chunks.push(`${dir} (node --test)\n${cleanOutput(result.output)}`);
  }

  const testRun: TestRun = {
    ran: true,
    at: new Date().toISOString(),
    exitCode,
    files: ranFiles,
    output: chunks.join('\n\n'),
    note: exitCode === 0 ? 'Susiję testai baigėsi be klaidos kodo.' : 'Bent vienas susijęs testas baigėsi su klaida. Žiūrėkite išrašą.',
  };
  cached.report.testRun = testRun;
  setCodeMapCache(cached.report);
  return NextResponse.json(testRun);
}
