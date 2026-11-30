/** Iš meta duomenų išima eilutes, kuriose gali būti raktų. Pačių reikšmių negrąžina. */

const SENSITIVE_NAME =
  /(api[_-]?key|secret|password|passwd|token|authorization|credential|anon[_-]?key|publishable|private[_-]?key|service[_-]?role)/i;

const KEY_LITERAL = /['"](?:sk|pk|sb|eyJ|AKIA)[A-Za-z0-9_\-]{8,}['"]/;

export function redactEvidence(line: string): string {
  const trimmed = line.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  if (/^[A-Z0-9_]{6,}=.+/.test(trimmed)) return '/* reikšmė paslėpta */';
  let safe = trimmed;
  if (SENSITIVE_NAME.test(safe) || KEY_LITERAL.test(safe)) {
    safe = safe.replace(/['"][^'"]{6,}['"]/g, '"***"');
  }
  if (KEY_LITERAL.test(safe)) safe = safe.replace(KEY_LITERAL, '"***"');
  safe = safe.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '***@***');
  return safe.slice(0, 180);
}

export function isEnvFile(relPath: string): boolean {
  const base = relPath.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
  return base === '.env' || base.startsWith('.env.') || base.endsWith('.pem');
}

/** Failai, kurių turinio į ataskaitą nededame net sutrumpinto. */
export function omitFileSnippets(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').toLowerCase();
  const base = norm.split('/').pop() ?? norm;
  if (isEnvFile(norm)) return true;
  if (base.includes('credential') || base.includes('secret') || base.includes('password')) return true;
  if (base === 'supabase-config.js') return true;
  if (norm.endsWith('src/config/index.ts') || norm.endsWith('src/config/index.js')) return true;
  return false;
}
