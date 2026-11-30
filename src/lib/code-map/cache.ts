let report: import('./types').AnalysisReport | null = null;

export function getCodeMapCache() {
  return report ? { report } : null;
}

export function setCodeMapCache(next: import('./types').AnalysisReport) {
  report = next;
}
