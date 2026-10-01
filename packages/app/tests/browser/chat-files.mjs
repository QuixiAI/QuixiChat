import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export async function exerciseChatFiles({ engine, profile, name, origin }) {
  const checks = [], requests = [], errors = [];
  const url = `${origin}/?archive=test-chat-first-${randomUUID()}`;
  let context, page;
  const open = async () => {
    context = await engine.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 900 } });
    page = await context.newPage();
    page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/v1/**', async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { data: [{ id: 'gpt-4.1-mini-2025-04-14', object: 'model' }] } });
      const body = route.request().postDataJSON(); requests.push(body);
      const events = [
        { id: 'test-response', model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'I received the attached test file.' }, finish_reason: null }] },
        { id: 'test-response', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ];
      return route.fulfill({ contentType: 'text/event-stream', body: events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n' });
    });
    await page.goto(url);
    await expect(page.getByRole('button', { name: 'Preferences', exact: true })).toBeVisible();
  };
  const search = async term => {
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search your history' }).fill(term);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Search results' })).toBeVisible();
  };
  try {
    await open();
    await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await page.locator('section.onboarding').getByRole('button', { name: 'Explore Quixi', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Documents', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Search your history', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Providers', exact: true }).click();
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'OpenAI', exact: true }) });
    await card.locator('summary').first().click();
    await card.getByLabel('API key', { exact: true }).fill('synthetic-test-key');
    await card.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Replace credential', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'New conversation', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Attach files', exact: true })).toBeEnabled();
    const text = 'The secret test flower is heliotrope-marigold-739.';
    const pick = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Attach files', exact: true }).click();
    await (await pick).setFiles({ name: 'garden-notes.md', mimeType: 'text/markdown', buffer: Buffer.from(text) });
    await expect(page.getByRole('button', { name: 'Remove garden-notes.md' })).toBeVisible();
    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer(); data.items.add(new File(['flower,count\nmarigold,7'], 'counts.csv', { type: 'text/csv' })); return data;
    });
    await page.locator('form.composer').dispatchEvent('drop', { dataTransfer: transfer });
    await transfer.dispose();
    await expect(page.getByRole('button', { name: 'Remove counts.csv' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('What does my note say?');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByText('I received the attached test file.', { exact: true })).toBeVisible();
    expect(JSON.stringify(requests[0])).toContain(text);
    await expect(page.getByRole('heading', { name: 'What does my note say?', exact: true })).toBeVisible();
    await expect(page.locator('.thread-list').getByRole('button', { name: 'What does my note say?', exact: true })).toBeVisible();
    const files = await page.evaluate(() => window.appAcceptance.records('attachments'));
    expect(files.items.some(file => file.filename === 'garden-notes.md')).toBe(true);
    checks.push('attach Markdown in chat, send its full text to a synthetic local provider, preserve original file');
    await search('heliotrope');
    await expect(page.getByRole('region', { name: 'Search results' }).getByRole('button', { name: 'garden-notes.md', exact: true })).toBeVisible({ timeout: 30000 });
    await page.getByRole('region', { name: 'Search results' }).getByRole('button', { name: 'garden-notes.md', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Import PDF', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Read from start', exact: true }).click();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    checks.push('text and CSV attach through picker and drop; searchable text opens from the result without ingestion');
    await page.getByRole('button', { name: 'New conversation', exact: true }).first().click();
    const pdf = await readFile(new URL('../../../documents/tests/fixtures/layout-table-code.pdf', import.meta.url));
    const picker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Attach files', exact: true }).click();
    await (await picker).setFiles({ name: 'chat-table.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(page.getByRole('button', { name: 'Remove chat-table.pdf' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Read this table.');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByText('I received the attached test file.', { exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'chat-table is ready to search.' })).toBeVisible({ timeout: 30000 });
    await search('cobalt');
    await expect(page.getByRole('region', { name: 'Search results' }).getByRole('button', { name: 'chat-table', exact: true })).toBeVisible();
    checks.push('sent PDF is extracted and indexed in the background while chat remains usable');
    await page.evaluate(() => window.appAcceptance.close());
    await context.close(); await open();
    await search('heliotrope');
    await expect(page.getByRole('region', { name: 'Search results' }).getByRole('button', { name: 'garden-notes.md', exact: true })).toBeVisible();
    await search('cobalt');
    await expect(page.getByRole('region', { name: 'Search results' }).getByRole('button', { name: 'chat-table', exact: true })).toBeVisible();
    checks.push('both file contents remain searchable after closing and reopening');
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Document ingestion', exact: true })).not.toBeVisible();
    await page.getByText('Advanced tools', { exact: true }).click();
    await page.getByText('Files & indexing', { exact: true }).click();
    await page.getByRole('button', { name: 'Document ingestion', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();
    checks.push('standalone ingestion remains reachable under two advanced disclosures');
    expect(errors).toEqual([]);
    await page.evaluate(() => window.appAcceptance.close());
  } catch (error) { console.error(await page?.locator('body').innerText()); console.error('documents', JSON.stringify(await page?.evaluate(() => window.appAcceptance.records('documents')))); throw error;
  } finally { await context?.close().catch(() => {}); }
  return { name, checks };
}
