import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

export async function exerciseChatUX({ engine, profile, name, origin }) {
  const checks = [], requests = [], errors = [];
  const url = `${origin}/?archive=test-chat-ux-${randomUUID()}`;
  let context, page;
  const modelA = 'gpt-4.1-mini-2025-04-14', modelB = 'claude-haiku-4-5-20251001';
  const open = async () => {
    context = await engine.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 900 } });
    page = await context.newPage();
    page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/v1/**', async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { data: [{ id: modelA, object: 'model' }, { id: modelB, type: 'model', display_name: 'Claude Haiku 4.5', created_at: '2025-10-01T00:00:00Z' }], has_more: false, first_id: modelA, last_id: modelB } });
      const body = route.request().postDataJSON(); requests.push(body);
      if (route.request().url().endsWith('count_tokens')) return route.fulfill({ json: { input_tokens: 120 } });
      if (body.model === modelB) {
        const events = [
          { type: 'message_start', message: { id: 'msg-test', type: 'message', role: 'assistant', model: modelB, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 0 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'The second provider remembers the garden.' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } },
          { type: 'message_stop' },
        ];
        return route.fulfill({ contentType: 'text/event-stream', body: events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('') });
      }
      const events = [
        { id: 'test-response', model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'The garden has blue flowers.' }, finish_reason: null }] },
        { id: 'test-response', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ];
      return route.fulfill({ contentType: 'text/event-stream', body: events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n' });
    });
    await page.goto(url);
    await expect(page.getByRole('button', { name: 'Preferences', exact: true })).toBeVisible();
  };
  const connect = async label => {
    await page.getByRole('button', { name: 'Providers', exact: true }).click();
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
    await card.locator('summary').first().click();
    await card.getByLabel('API key', { exact: true }).fill('synthetic-local-ux-key');
    await card.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Disconnect', exact: true })).toBeVisible();
  };
  const chat = () => page.locator('.thread-list').getByRole('button', { name: 'UX garden', exact: true });
  try {
    await open();
    await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await page.locator('section.onboarding').getByRole('button', { name: 'Explore Quixi', exact: true }).click();
    await connect('OpenAI'); await connect('Anthropic');
    await page.locator('.new-chat').click();
    await expect(page.getByRole('textbox', { name: 'Search your history' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Older messages', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Count prompt tokens', exact: true })).not.toBeVisible();
    await page.getByRole('button', { name: 'Chat details', exact: true }).click();
    if (!(await page.getByRole('textbox', { name: 'Title', exact: true }).isVisible())) {
      await page.getByText('Conversation settings', { exact: true }).click();
    }
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('UX garden');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'UX garden', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close chat details', exact: true }).click();
    await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption(JSON.stringify(['openai', modelA]));
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Remember our blue garden.');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByText('The garden has blue flowers.', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('');
    await expect(page.getByRole('region', { name: 'Conversation messages' }).getByRole('button', { name: 'View source', exact: true })).toHaveCount(0);
    checks.push('chat opens without search or dead pagination controls and sends a real UI request to the local provider fixture');

    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('What do you remember?');
    await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption(JSON.stringify(['anthropic', modelB]));
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('What do you remember?');
    const switchCheck = page.getByRole('checkbox', { name: /I reviewed this switch/ });
    if (await switchCheck.isVisible()) await switchCheck.check();
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByText('The second provider remembers the garden.', { exact: true })).toBeVisible();
    const requestB = requests.find(request => request.model === modelB && request.messages);
    expect(JSON.stringify(requestB.messages)).toContain('Remember our blue garden.');
    expect(JSON.stringify(requestB.messages)).toContain('The garden has blue flowers.');
    checks.push('one model picker switches providers mid-conversation, retains the draft, and sends prior user and assistant messages');

    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Unsent draft stays with this chat.');
    await page.getByRole('link', { name: 'Quixi home', exact: true }).click();
    await chat().click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Unsent draft stays with this chat.');
    await expect(page.getByRole('combobox', { name: 'Model', exact: true })).toHaveValue(JSON.stringify(['anthropic', modelB]));
    await page.locator('.new-chat').click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('');
    await chat().click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Unsent draft stays with this chat.');
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('');
    checks.push('switching between conversations restores each unsent text draft during the session');
    await mkdir('test-results/chat-ux', { recursive: true });
    await page.screenshot({ path: `test-results/chat-ux/${name}-desktop.png` });
    const layout = await page.evaluate(() => {
      const transcript = document.querySelector('.messages').getBoundingClientRect();
      const composer = document.querySelector('.composer').getBoundingClientRect();
      return { transcriptHeight: transcript.height, noOverlap: transcript.bottom <= composer.top + 1, composerBottom: composer.bottom, height: innerHeight, noHorizontalScroll: document.documentElement.scrollWidth <= innerWidth };
    });
    expect(layout.transcriptHeight).toBeGreaterThan(100); expect(layout.noOverlap).toBe(true); expect(layout.composerBottom).toBeLessThanOrEqual(layout.height); expect(layout.noHorizontalScroll).toBe(true);
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await page.getByLabel('Theme', { exact: true }).selectOption('terminal');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'terminal');
    await chat().click();
    await page.screenshot({ path: `test-results/chat-ux/${name}-dark.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/chat-ux/${name}-mobile.png` });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.locator('.new-chat')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 900 });
    checks.push('desktop transcript and composer do not overlap; dark theme and mobile navigation work without horizontal overflow');

    await page.getByRole('button', { name: 'Export history', exact: true }).click();
    await page.getByRole('button', { name: 'Prepare Quixi archive', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save prepared export', exact: true })).toBeEnabled({ timeout: 30000 });
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save prepared export', exact: true }).click();
    const download = await saved;
    expect(await download.failure()).toBe(null);
    expect(download.suggestedFilename()).toMatch(/\.tar$/);
    checks.push('history ownership flow prepares and downloads a portable archive');
    await page.evaluate(() => window.appAcceptance.close());
    await context.close(); await open();
    await chat().click();
    await expect(page.getByText('The second provider remembers the garden.', { exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Model', exact: true })).toContainText(modelB);
    await connect('OpenAI'); await connect('Anthropic'); await chat().click();
    await expect(page.getByRole('combobox', { name: 'Model', exact: true })).toHaveValue(JSON.stringify(['anthropic', modelB]));
    checks.push('saved history and the chosen provider/model survive closing and reopening; reconnecting credentials restores the selection');
    expect(errors).toEqual([]);
    await page.evaluate(() => window.appAcceptance.close());
  } catch (error) { console.error(await page?.locator('body').innerText()); throw error; }
  finally { await context?.close().catch(() => {}); }
  return { name, checks };
}
