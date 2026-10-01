import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

export async function exerciseUtilityAudit({ engine, profile, name, origin }) {
  const checks = [], errors = [];
  const context = await engine.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(String(error)));
  await mkdir('test-results/utility-audit', { recursive: true });
  const capture = async screen => {
    await expect(page.getByText('Stored on this device', { exact: true })).toHaveCount(0);
    await expect(page.locator('.topbar')).not.toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/utility-audit/${name}-${screen}.png`, fullPage: true });
  };
  const preferences = async () => {
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await page.getByText('Advanced tools', { exact: true }).click();
  };
  try {
    await page.goto(`${origin}/?archive=test-utility-${randomUUID()}&invalid-relay=1`);
    await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Search your history', exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(page.locator('section.onboarding')).toBeVisible();
    await capture('setup');
    await page.locator('section.onboarding').getByRole('button', { name: 'Explore Quixi', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Search your history', exact: true })).toBeVisible();
    await expect(page.locator('.suggestions')).toHaveCount(0);
    await capture('library');
    checks.push('setup and library retain their tasks without duplicate shortcut cards, desktop headers, or storage badges');
    await page.locator('.new-chat').click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
    await expect(page.getByText('More options', { exact: true })).toHaveCount(0);
    await capture('chat');
    await page.getByRole('button', { name: 'Providers', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
    await expect(page.locator('.quixi-provider-card')).toHaveCount(2);
    await capture('providers');
    checks.push('unconfigured chat and providers show one actionable connection explanation instead of unusable settings and repeated unavailable cards');
    await page.getByRole('button', { name: 'Import history', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Choose JSON or ZIP export', exact: true })).toBeEnabled();
    await expect(page.getByRole('heading', { name: 'Saved imports', exact: true })).toHaveCount(0);
    await expect(page.getByText('Storage details', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('import-notify-optin')).toHaveCount(0);
    await capture('imports');
    await page.getByRole('button', { name: 'Export history', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Prepare Quixi archive', exact: true })).toBeEnabled();
    await expect(page.getByRole('region', { name: 'Saved archive work', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('export-notify-optin')).toHaveCount(0);
    await capture('exports-restore');
    checks.push('import and export keep working entry points while empty work sections, idle notification prompts and speculative estimates are absent');
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Reload preferences', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show first-time setup again', exact: true })).toHaveCount(0);
    await expect(page.getByText('Saved routing presets', { exact: true })).toHaveCount(0);
    await page.getByLabel('Theme', { exact: true }).selectOption('cool-minimal');
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await capture('preferences');
    checks.push('preferences report saving after an edit, without permanent reassurance, setup timestamps or empty routing controls');
    await page.getByText('Advanced tools', { exact: true }).click();
    await page.getByRole('button', { name: 'Conversation portability', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Open providers', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Analyse the library', exact: true })).toHaveCount(0);
    await capture('portability');
    await preferences();
    await page.getByText('Files & indexing', { exact: true }).click();
    await page.getByRole('button', { name: 'Document ingestion', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Import PDF', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Next documents', exact: true })).toHaveCount(0);
    await expect(page.getByText('Loading documents…', { exact: true })).toHaveCount(0);
    await capture('documents');
    await preferences();
    await page.getByText('Files & indexing', { exact: true }).click();
    await page.getByRole('button', { name: 'Search indexing', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Semantic search', exact: true })).toBeVisible();
    await capture('indexing');
    checks.push('portability, document management and search-index settings retain useful actions without empty pagination and duplicate prose');
    await preferences();
    await page.getByRole('button', { name: 'Storage health', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export backup', exact: true })).toBeEnabled();
    await capture('storage');
    await page.getByText('Diagnostics & repair', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save diagnostics report', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Run diagnostics', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save diagnostics report', exact: true })).toBeEnabled({ timeout: 30000 });
    await capture('diagnostics');
    await page.getByText('Diagnostics & repair', { exact: true }).click();
    for (const [label, button, screen] of [
      ['Check stored files', 'Start storage scan', 'file-health'],
      ['Check conversation records', 'Start Doctor audit', 'history-health'],
      ['Verify file contents', 'Verify file contents', 'file-verification'],
    ]) {
      await page.locator('summary').filter({ hasText: new RegExp(`^${label}$`) }).click();
      await expect(page.getByRole('button', { name: button, exact: true })).toBeEnabled();
      await capture(screen);
      await page.locator('summary').filter({ hasText: new RegExp(`^${label}$`) }).click();
    }
    checks.push('storage, diagnostics and all three integrity tools remain accessible; report download appears only after a real report exists');
    expect(errors).toEqual([]);
    await page.evaluate(() => window.appAcceptance.close());
  } catch (error) { console.error(await page.locator('body').innerText()); throw error; }
  finally { await context.close().catch(() => {}); }
  return { name, checks };
}
