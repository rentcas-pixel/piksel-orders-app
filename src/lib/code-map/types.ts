/** Kodo žemėlapio duomenys. Skaičiai turi ateiti iš Git arba statinės analizės. */

export type Confidence = 'static' | 'unknown';

export type RiskLevel = 'aukšta' | 'vidutinė' | 'žema' | 'nežinoma';

export type ImpactKind = 'direct' | 'indirect';

export type ChangeSource = 'range' | 'worktree' | 'untracked';

export interface ModuleInfo {
  id: string;
  projectId: string;
  title: string;
  summary: string;
  /** Kur programoje rastas šis pavadinimas. */
  nameSource: string;
  /** Bendras failas, per kurį antras poveikio žingsnis neeinamas. */
  hub: boolean;
  order: number;
}

export interface MapFunction {
  name: string;
  line: number;
  exported: boolean;
}

export interface MapImport {
  /** Tuščia, jei nepavyko susieti su projekto failu. */
  to: string;
  spec: string;
  kind: 'import' | 'require' | 'api' | 'script';
  confidence: Confidence;
  /** npm, node: arba http biblioteka, ne projekto failas. */
  external: boolean;
  line: number;
  evidence: string;
}

export interface MapFile {
  id: string;
  projectId: string;
  path: string;
  moduleId: string;
  subsystemId: string;
  subsystemLabel: string;
  functions: MapFunction[];
  functionOverflow: number;
  parseStatus: 'parsed' | 'partial' | 'skipped' | 'failed';
  parseNote?: string;
  imports: MapImport[];
  tables: Array<{ name: string; line: number }>;
}

export interface FileChange {
  projectId: string;
  path: string;
  fileId: string;
  rangeAdded: number | null;
  rangeDeleted: number | null;
  worktreeAdded: number | null;
  worktreeDeleted: number | null;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked';
  sources: ChangeSource[];
  latestDate: string | null;
  commits: Array<{ sha: string; date: string; subject: string }>;
  binary: boolean;
  inMap: boolean;
}

export interface ModuleLink {
  from: string;
  to: string;
  kind: 'uses' | 'api' | 'indirect' | 'shared-table' | 'hub';
  confidence: Confidence;
  evidence: string[];
}

export interface ImpactItem {
  changedFileId: string;
  affectedFileId: string;
  kind: ImpactKind;
  confidence: Confidence;
  viaFileId?: string;
  evidence: string;
}

export interface ProjectReport {
  id: string;
  title: string;
  /** Vietinis kelias redaktoriaus nuorodai. Ne slaptas raktas. */
  root: string;
  branch: string | null;
  head: string | null;
  base: string | null;
  baseResolved: string | null;
  gitStatus: 'ok' | 'failed' | 'partial';
  gitError: string | null;
  compareLabel: string;
  commits: Array<{ sha: string; date: string; subject: string }>;
  ignoredChangeCount: number;
  ignoredChangeExamples: string[];
}

export interface TestRun {
  ran: boolean;
  at: string | null;
  exitCode: number | null;
  files: string[];
  output: string;
  note: string;
}

export interface AnalysisReport {
  generatedAt: string;
  baseRequest: string;
  includeWorktree: boolean;
  limitations: string[];
  notScanned: Array<{ path: string; reason: string }>;
  projects: ProjectReport[];
  modules: ModuleInfo[];
  files: MapFile[];
  changes: FileChange[];
  links: ModuleLink[];
  impacts: ImpactItem[];
  impactsTruncated: boolean;
  suggestedTests: string[];
  aiHypotheses: { generated: false; reason: string };
  testRun: TestRun;
  stats: {
    fileCount: number;
    parsedCount: number;
    failedCount: number;
    unknownImportCount: number;
    unassignedFileCount: number;
  };
}

export interface AnalyzeOptions {
  pocketRoot?: string;
  base?: string;
  includeWorktree?: boolean;
  now?: Date;
}
