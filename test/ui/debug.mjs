import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const dataDir = mkdtempSync(join(tmpdir(), 'family-gross-debug-'));
writeFileSync(
  join(dataDir, 'budget.json'),
  JSON.stringify({
    schemaVersion: 1,
    settings: { theme: 'light' },
    members: [],
    entries: [],
    recurring: [],
    dismissedGenerations: []
  })
);

const logs = [];
const app = await electron.launch({
  executablePath: require('electron'),
  args: [join(process.cwd(), 'dist', 'main', 'main.js')],
  env: { ...process.env, FAMILY_GROSS_DATA_DIR: dataDir },
  stderr: 'pipe'
});
const appProcess = app.process();
appProcess.stderr.on('data', (chunk) => logs.push(`main-stderr: ${chunk.toString().trim()}`));
appProcess.stdout.on('data', (chunk) => logs.push(`main-stdout: ${chunk.toString().trim()}`));

const window = await app.firstWindow();
window.on('console', (msg) => logs.push(`${msg.type()}: ${msg.text()}`));
window.on('pageerror', (error) => logs.push(`pageerror: ${error.message}`));
await window.waitForTimeout(2500);

console.log('url:', window.url());
console.log('budgetApi type:', await window.evaluate(() => typeof window.budgetApi));
console.log('debug hook:', await window.evaluate(() => typeof window.familyGrossDebug));
console.log('script tags:', await window.evaluate(() => [...document.querySelectorAll('script')].map((s) => s.src)));
console.log('view length:', await window.evaluate(() => document.getElementById('view')?.innerHTML.length ?? -1));
console.log(
  'layout:',
  await window.evaluate(() => {
    const toggle = document.getElementById('theme-toggle');
    const nav = document.querySelector('.month-nav');
    const topbar = document.querySelector('.topbar');
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      topbarBottom: topbar?.getBoundingClientRect().bottom ?? -1,
      navBottom: nav?.getBoundingClientRect().bottom ?? -1,
      toggleRight: toggle?.getBoundingClientRect().right ?? -1,
      toggleVisible: toggle !== undefined && toggle.getBoundingClientRect().right <= window.innerWidth
    };
  })
);
console.log('logs:', logs.join('\n') || '(none)');

await app.close();
rmSync(dataDir, { recursive: true, force: true });
