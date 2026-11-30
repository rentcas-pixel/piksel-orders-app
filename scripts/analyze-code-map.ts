import { analyzeCodeMap } from '../src/lib/code-map/analyze';
import { rollupModules } from '../src/lib/code-map/view-model';

async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--committed-only');
  const report = await analyzeCodeMap({
    base: args[0] || 'main',
    includeWorktree: !process.argv.includes('--committed-only'),
  });

  const rows = rollupModules(report).filter((row) => row.files.length > 0);
  const changed = rows.filter((row) => row.state === 'changed');
  console.log(`Analizė: ${report.generatedAt}`);
  console.log(`Failai: ${report.stats.fileCount}, neperskaityta: ${report.stats.failedCount}, nepriskirta: ${report.stats.unassignedFileCount}`);
  for (const project of report.projects) {
    console.log(`${project.title}: ${project.compareLabel}${project.gitError ? ` (${project.gitError})` : ''}`);
  }
  console.log('Pakeisti moduliai:');
  for (const row of changed) {
    console.log(`- ${row.module.title}: +${row.added} / -${row.deleted}, ${row.changes.length} fail.`);
  }
  if (changed.length === 0) console.log('- nėra');
  console.log('Atidarykite http://localhost:3000/dev/zemelapis ir paspauskite „Atnaujinti analizę“.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
