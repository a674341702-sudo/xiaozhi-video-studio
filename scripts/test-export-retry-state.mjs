import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const start = source.indexOf('async function handleExport()');
const end = source.indexOf('\nfunction showProgress(', start);
assert.ok(start >= 0 && end > start, 'export handler must remain identifiable');
const handler = source.slice(start, end);
const recoveryTry = handler.indexOf('  try {');
assert.ok(recoveryTry >= 0 && handler.indexOf('pause();', recoveryTry) > recoveryTry,
  'export UI setup must be inside the recovery try/finally boundary');
assert.ok(handler.indexOf('btnExport.disabled = true', recoveryTry) > recoveryTry,
  'the export button lock must be inside the recovery try/finally boundary');
assert.ok(handler.indexOf('btnExport.disabled = true') < handler.indexOf('  try {'),
  'no fallible UI lock operation may run before export recovery begins');
assert.match(handler, /const restoreUi = \\(label, action\\) => \\{[\\s\\S]*?try \\{ action\\(\\); \\} catch \\(cleanupError\\)/,
  'UI cleanup operations must be isolated so one failure cannot block the rest');
assert.match(handler, /restoreUi\\('进度窗口', hideProgress\\);[\\s\\S]*?restoreUi\\('导出按钮'/,
  'progress and export controls must be restored independently');
assert.ok(handler.indexOf('progressCancelBtn.onclick', recoveryTry) > recoveryTry,
  'cancel-button setup must also be protected by export recovery');
assert.match(handler, /exportAbortController = new AbortController\(\)/);
assert.match(handler, /catch \(err\)[\s\S]*?getExportErrorMessage\(err\)/);
assert.match(handler, /finally \{[\s\S]*?exportAbortController = null;[\s\S]*?isExporting = false;[\s\S]*?btnExport\.disabled = false/);
assert.ok(!handler.includes('composition.clear()'), 'failed export must preserve the editable timeline so the merchant can retry');
assert.match(handler, /progressCancelBtn\.disabled = true;[\s\S]*?progressCancelBtn\.textContent = '取消导出'/);
console.log('Export failure recovery and retry-state contract tests passed.');
