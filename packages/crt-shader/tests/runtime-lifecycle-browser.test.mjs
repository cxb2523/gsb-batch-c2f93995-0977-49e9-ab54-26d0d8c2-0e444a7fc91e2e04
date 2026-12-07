import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {chromium, firefox, webkit} from 'playwright';

// Browser contracts for createRuntime cancellation/context reconstruction and
// CRTRenderer cache lifecycle. The fixture runs all scenarios in one page and
// returns a per-scenario report; a single failure fails the whole test.
test('runtime cancellation, context rebuild and cache invalidation contracts', async () => {
  const fixturePath = fileURLToPath(new URL('./runtime-lifecycle-fixture.js', import.meta.url));
  const bundle = await build({entryPoints: [fixturePath], bundle: true, write: false, format: 'esm'});
  const name = process.env.CRT_TEST_BROWSER || 'chromium';
  const browser = await {chromium, firefox, webkit}[name].launch({
    headless: true,
    ...(name === 'chromium' ? {channel: process.env.CRT_TEST_BROWSER_CHANNEL || 'chrome'} : {}),
  });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.setContent('<html><body></body></html>');
    await page.addScriptTag({content: bundle.outputFiles[0].text, type: 'module'});
    await page.waitForFunction(() => window.lifecycle);
    const {report} = await page.evaluate(() => window.lifecycle.run());
    for (const entry of report) {
      console.log(`${entry.ok ? 'PASS' : 'FAIL'}  ${entry.name}${entry.message ? `\n        ${entry.message}` : ''}`);
    }
    assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join(' | ')}`);
    const failed = report.filter(entry => !entry.ok);
    assert.equal(failed.length, 0, `lifecycle scenarios failed:\n${failed.map(entry => `${entry.name}: ${entry.message}`).join('\n')}`);
    assert.ok(report.length >= 10, `expected all lifecycle scenarios, got ${report.length}`);
    await page.close();
  } finally {
    await browser.close();
  }
});
