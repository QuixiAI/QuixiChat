import { chromium, webkit, expect } from '@playwright/test';
import { build, preview } from 'vite';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
const temporary = await mkdtemp(resolve(tmpdir(), 'quixi-utility-restore-'));
const root = resolve('packages/app/src/features/archives/tests/browser');
const outDir = resolve(temporary, 'dist');
let server;
const results = [];
try {
  await build({ configFile: false, root, build: { outDir, emptyOutDir: true, target: 'esnext' }, logLevel: 'warn' });
  server = await preview({ configFile: false, root, build: { outDir }, preview: { host: '127.0.0.1', port: 0, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } }, logLevel: 'warn' });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  await mkdir('test-results/utility-audit', { recursive: true });
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const context = await engine.launchPersistentContext(resolve(temporary, name), { headless: true, viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      const button = label => page.getByRole('button', { name: label, exact: true });
      await page.goto(url);
      await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Library', exact: true }).click();
      await page.locator('section.onboarding').getByRole('button', { name: 'Explore Quixi', exact: true }).click();
      await button('New conversation').click();
      await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
      await button('Export history').click();
      await expect(button('Choose portable archive')).toBeEnabled();
      await button('Prepare Quixi archive').click();
      await expect(button('Save prepared export')).toBeVisible({ timeout: 30000 });
      const downloaded = page.waitForEvent('download');
      await button('Save prepared export').click();
      const saved = resolve(temporary, `${name}.tar`);
      await (await downloaded).saveAs(saved);
      const choosing = page.waitForEvent('filechooser');
      await button('Choose portable archive').click();
      await (await choosing).setFiles(saved);
      await expect(page.getByRole('heading', { name: 'Validated candidate', exact: true })).toBeVisible({ timeout: 60000 });
      await button('Prepare replacement review').click();
      await expect(page.getByRole('heading', { name: 'Review replacement', exact: true })).toBeVisible();
      await expect(page.getByText(/The previous archive will be kept/)).toBeVisible();
      await page.screenshot({ path: `test-results/utility-audit/${name}-restore-review.png`, fullPage: true });
      await page.reload();
      await button('Export history').click();
      await expect(button('Review saved restore')).toBeVisible({ timeout: 30000 });
      expect(errors).toEqual([]);
      results.push({ name, checks: ['Production export downloads a real backup', 'Restore validates the backup and presents the replacement warning', 'Saved restore review survives reopening'], pageErrors: errors });
      console.log(`${name}: export and restore review passed`);
    } finally { await context.close(); }
  }
  await writeFile('test-results/utility-restore.json', JSON.stringify(results, null, 2));
} finally {
  await server?.httpServer.close();
  await rm(temporary, { recursive: true, force: true });
}
