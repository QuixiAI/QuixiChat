import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function open(engine, profile, url, { expectProviders = true } = {}) {
  const context = await engine.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.goto(url);
  await expect(page.getByRole('button', { name: 'Preferences', exact: true })).toBeVisible();
  if (expectProviders) await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  return { context, page, errors };
}
const onboarding = page => page.locator('section.onboarding');
export async function exerciseOnboarding({ engine, profile, name, origin }) {
  const evidence = { name, checks: [] };
  const url = `${origin}/?archive=test-app-onboarding-${randomUUID()}`;
  let { context, page, errors } = await open(engine, profile, url);
  try {
    await expect(onboarding(page).getByRole('heading', { name: 'Your conversations, together.' })).toBeVisible();
    await expect(onboarding(page).getByRole('button', { name: 'Import your history', exact: true })).toBeVisible();
    await expect(onboarding(page).getByRole('button', { name: 'Connect a provider', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Search your history' })).toHaveCount(0);
    await expect(page.getByTestId('storage-backend')).not.toBeVisible();
    expect((await page.evaluate(() => window.appAcceptance.preferences())).onboardingCompletedAt).toBe(null);
    evidence.checks.push('first run offers import and provider setup; technical diagnostics and duplicate landing actions are not in the primary flow');

    await onboarding(page).getByRole('button', { name: 'Import your history', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Import your history' })).toBeVisible();
    await expect(page.getByLabel('Source account label')).toBeVisible();
    await page.getByText('Import from an installed browser extension', { exact: true }).click();
    await expect(page.getByTestId('extension-pairing-code')).toHaveText(/^\d{6}$/);
    await page.getByRole('button', { name: '← Back to setup', exact: true }).click();
    await expect(onboarding(page)).toBeVisible();
    evidence.checks.push('import has a required account label, optional extension pairing and a direct return to setup');

    // A selected conversation used to make setup inaccessible, including from Preferences.
    await page.getByRole('button', { name: 'New conversation', exact: true }).first().click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await page.getByRole('button', { name: 'Continue setup', exact: true }).click();
    await expect(onboarding(page)).toBeVisible();
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await expect(page.getByLabel('Show message timestamps', { exact: true })).toBeEnabled();
    await page.getByLabel('Show message timestamps', { exact: true }).click();
    await expect(page.getByLabel('Show message timestamps', { exact: true })).toBeChecked();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Continue setup', exact: true }).click();
    await onboarding(page).getByRole('button', { name: 'Finish setup', exact: true }).click();
    await expect(onboarding(page)).toHaveCount(0);
    const completed = (await page.evaluate(() => window.appAcceptance.preferences())).onboardingCompletedAt;
    expect(typeof completed).toBe('number');
    evidence.checks.push('setup can resume with a selected conversation and finish on the first attempt after changing shared preferences');
    expect(errors).toEqual([]);
    await page.evaluate(() => window.appAcceptance.close());
    await context.close();
    ({ context, page, errors } = await open(engine, profile, url, { expectProviders: false }));
    await expect(page.getByRole('heading', { name: 'Search your history' })).toBeVisible();
    await expect(onboarding(page)).toHaveCount(0);
    expect((await page.evaluate(() => window.appAcceptance.preferences())).onboardingCompletedAt).toBe(completed);
    evidence.checks.push('completion survives closing and reopening the persistent browser profile');
    await page.getByRole('button', { name: 'New conversation', exact: true }).first().click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Search your history' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('button', { name: 'Preferences', exact: true })).not.toBeVisible();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Preferences', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Preferences', exact: true })).not.toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });
    evidence.checks.push('Library returns to the landing page; phone navigation opens, closes after selection, and does not overflow');


    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Show first-time setup again', exact: true })).toHaveCount(0);
    await page.getByText('Advanced tools', { exact: true }).click();
    await page.getByText('Files & indexing', { exact: true }).click();
    await page.getByRole('button', { name: 'Search indexing', exact: true }).click();
    await page.getByRole('button', { name: 'Enable local semantic search', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 300_000 });
    await page.getByText('Index status & technical details', { exact: true }).click();
    await expect(page.getByTestId('semantic-backend')).toHaveText(/WASM SIMD · CPU|WebGPU · FP(16|32)/, { timeout: 300_000 });
    expect((await page.evaluate(() => window.appAcceptance.preferences())).onboardingCompletedAt).toBe(completed);
    evidence.checks.push('optional search can be enabled from preferences without restarting completed setup');
    expect(errors).toEqual([]);
    await page.evaluate(() => window.appAcceptance.close());
  } finally {
    await context.close().catch(() => {});
  }
  return evidence;
}
