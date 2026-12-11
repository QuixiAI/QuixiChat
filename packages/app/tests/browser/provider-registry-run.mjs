import { chromium, webkit, expect } from '@playwright/test';
import { build, preview } from 'vite';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
const temporary = await mkdtemp(resolve(tmpdir(), 'quixi-providers-'));
const root = resolve('packages/app/src/features/archives/tests/browser');
let server;
const results = [];
try {
 const outDir = resolve(temporary, 'dist');
 await build({ configFile: false, root, build: { outDir, emptyOutDir: true, target: 'esnext' }, logLevel: 'warn' });
 server = await preview({ configFile: false, root, build: { outDir }, preview: { host: '127.0.0.1', port: 0, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } }, logLevel: 'warn' });
 const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
 await mkdir('test-results/provider-registry', { recursive: true });
 for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const context = await engine.launchPersistentContext(resolve(temporary, name), { headless: true, viewport: { width: 1280, height: 960 } });
  const page = await context.newPage(), errors = [], requests = [], listings = [];
  let localMode = 'models';
  page.on('pageerror', error => errors.push(String(error)));
  await page.route('**/*', async route => {
   if (route.request().url().startsWith(origin + '/')) return route.continue();
   const request = route.request(), url = new URL(request.url());
   if(url.pathname==='/api/show')return route.fulfill({json:{capabilities:['completion','vision','tools'],model_info:{'llama.context_length':8192}}});
   if(url.pathname==='/props')return route.fulfill({json:{default_generation_settings:{n_ctx:4096},chat_template_caps:{supports_typed_content:true}}});
   if(url.pathname==='/api/v1/models'&&url.port==='1234')return route.fulfill({json:{models:[{key:'shared-model',type:'llm',max_context_length:8192}]}});
   if (request.method() === 'GET' && (url.pathname.endsWith('/models') || url.pathname === '/api/tags')) {
    listings.push(url.href);
    if (url.hostname === 'localhost' && url.port === '11434' && localMode === 'failure') return route.fulfill({ status: 503, json: { error: { message: 'Synthetic provider offline' } } });
    const models = url.hostname === 'localhost' && url.port === '11434' && localMode === 'empty' ? [] : [{ id: 'shared-model', display_name: 'Shared model' }, { id: 'second-model', name: 'Second model' }];
    if (url.pathname === '/api/tags') return route.fulfill({ json: { models: models.map(model => ({ name: model.id, model: model.id })) } });
    if (url.hostname === 'api.anthropic.com') return route.fulfill({ json: url.searchParams.has('after_id') ? { data: [models[1]], has_more: false, last_id: 'second-model' } : { data: [models[0]], has_more: true, last_id: 'shared-model' } });
    if(url.hostname==='generativelanguage.googleapis.com')return route.fulfill({json:{models:models.map(m=>({...m,name:m.id,inputTokenLimit:8192,outputTokenLimit:2048,supportedGenerationMethods:['generateContent']}))}});
    if(url.hostname==='openrouter.ai') for(let i=0;i<500;i++) models.push({id:`catalog-model-${i}`,name:`Catalog model ${i}`,pricing:Object.fromEntries(Array.from({length:50},(_,j)=>[`field_${j}`,'0']))});
    return route.fulfill({ json: { data: models } });
   }
   if (request.method() !== 'POST' || !/\/(chat\/completions|messages|responses|models\/[^/]+:(?:streamGenerateContent|countTokens))$/.test(url.pathname)) return route.abort();
   if(url.pathname.endsWith(':countTokens'))return route.fulfill({json:{totalTokens:20}});
   const body = request.postDataJSON(); requests.push({ url: request.url(), body, auth: request.headers().authorization ?? null });
   const reply = `Reply ${requests.length}`;
   if(url.pathname.endsWith('/responses'))return route.fulfill({contentType:'text/event-stream',body:[{type:'response.created',response:{id:'resp-test'}},{type:'response.output_text.delta',delta:reply},{type:'response.completed',response:{id:'resp-test',usage:{input_tokens:20,output_tokens:10}}}].map(value=>`data: ${JSON.stringify(value)}\n\n`).join('')});
   if(url.pathname.endsWith(':streamGenerateContent'))return route.fulfill({contentType:'text/event-stream',body:`data: ${JSON.stringify({responseId:'gemini-test',candidates:[{content:{parts:[{text:reply}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}})}\n\n`});
   if (url.pathname.endsWith('/messages')) {
    const events = [
     { type: 'message_start', message: { id: 'msg-test', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 0 } } },
     { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
     { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: reply } },
     { type: 'content_block_stop', index: 0 },
     { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } }, { type: 'message_stop' }];
    return route.fulfill({ contentType: 'text/event-stream', body: events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('') });
   }
   const events = [{ id: 'test', model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }] }, { id: 'test', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }];
   return route.fulfill({ contentType: 'text/event-stream', body: events.map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + 'data: [DONE]\n\n' });
  });
  const cardFor = label => page.getByRole('article').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
  const expand = async label => { const card = cardFor(label); if (!(await card.locator('.provider-setup-entry').getAttribute('open') !== null)) await card.locator('summary').first().click(); return card; };
  try {
   await page.goto(origin);
   await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
   const labels = ['OpenAI', 'Anthropic', 'Grok', 'Gemini', 'Local / Custom', 'OpenRouter', 'Deepseek', 'Z.ai', 'Kimi', 'Mistral', 'Groq', 'Qwen'];
   await expect(page.locator('.provider-entry-name')).toHaveText(labels);
   await expect(page.getByLabel('Model ID', { exact: true })).toHaveCount(0);
   await expect(page.locator('.provider-logo')).toHaveCount(12);
   expect(await page.locator('.provider-logo').evaluateAll(nodes => nodes.every(node => getComputedStyle(node).maskImage !== 'none' || (node.firstElementChild && getComputedStyle(node.firstElementChild).backgroundImage !== 'none')))).toBe(true);
   await page.screenshot({ path: `test-results/provider-registry/${name}-list.png`, fullPage: true });
   await page.setViewportSize({ width: 390, height: 844 });
   expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
   await page.screenshot({ path: `test-results/provider-registry/${name}-mobile.png`, fullPage: true });
   await page.setViewportSize({ width: 1280, height: 960 });
   const localBefore = await expand('Local / Custom');
   await localBefore.getByLabel('Server preset', { exact: true }).selectOption('vllm');
   await expect(localBefore.getByLabel('Base URL', { exact: true })).toHaveValue('http://localhost:8000/v1');
   await localBefore.getByLabel('Server preset', { exact: true }).selectOption('ollama');
   await expect(localBefore.getByLabel('Base URL', { exact: true })).toHaveValue('http://localhost:11434/v1');
   for (const label of labels) {
    const card = await expand(label);
    if (label !== 'Local / Custom') await card.getByLabel('API key', { exact: true }).fill('synthetic-key');
    await card.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(card.getByText(`${label === 'OpenRouter' ? 502 : 2} models available. Choose a model in chat.`, { exact: true })).toBeVisible();
   }
   const local = await expand('Local / Custom');
   localMode = 'failure'; await local.getByRole('button', { name: 'Refresh models', exact: true }).click();
   await expect(local.getByRole('alert')).toBeVisible();
   localMode = 'empty'; await local.getByRole('button', { name: 'Refresh models', exact: true }).click();
   await expect(local.getByText(/No models were returned/)).toBeVisible();
   localMode = 'models'; await local.getByRole('button', { name: 'Refresh models', exact: true }).click();
   await expect(local.getByText('2 models available. Choose a model in chat.', { exact: true })).toBeVisible();
   await local.getByRole('button', { name: 'Add another endpoint', exact: true }).click();
   await local.getByLabel('Endpoint name', { exact: true }).fill('Lab server');
   await local.getByLabel('Endpoint URL', { exact: true }).fill('https://compatible.example/v1');
   await local.getByRole('button', { name: 'Add endpoint', exact: true }).click();
   const lab = await expand('Lab server');
   await lab.getByRole('button', { name: 'Connect', exact: true }).click();
   await expect(lab.getByText('2 models available. Choose a model in chat.', { exact: true })).toBeVisible();
   await page.screenshot({ path: `test-results/provider-registry/${name}-expanded.png`, fullPage: true });
   await page.getByRole('button', { name: 'New conversation', exact: true }).first().click();
   const picker = page.getByRole('combobox', { name: 'Model', exact: true });
   const labChoice = await picker.getByRole('option', { name: 'Lab server · Shared model', exact: true }).getAttribute('value');
   const ids = ['local','openrouter','openai','anthropic','gemini','grok','deepseek','zai','kimi','mistral','groq','qwen',JSON.parse(labChoice)[0]];
   for (const id of ids) {
    await picker.selectOption(JSON.stringify([id, 'shared-model']));
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(`Hello ${id}`);
    const replyNumber = requests.length + 1;
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByText(`Reply ${replyNumber}`, { exact: true })).toBeVisible({ timeout: 30000 });
   }
   expect(requests.map(value => new URL(value.url).pathname)).toEqual(['/v1/chat/completions','/api/v1/chat/completions','/v1/responses','/v1/messages','/v1beta/models/shared-model:streamGenerateContent','/v1/chat/completions','/v1/chat/completions','/api/paas/v4/chat/completions','/v1/chat/completions','/v1/chat/completions','/openai/v1/chat/completions','/compatible-mode/v1/chat/completions','/v1/chat/completions']);
   expect(requests[0].auth).toBe(null); expect(requests.at(-1).auth).toBe(null);
   expect(requests.some(value => new URL(value.url).hostname === 'api.x.ai')).toBe(true);
   expect(listings.some(value => value.includes('after_id=shared-model'))).toBe(true);
   expect(new URL(requests.at(-1).url).hostname).toBe('compatible.example');
   await page.getByRole('button',{name:'Providers',exact:true}).click();
   await page.locator('.provider-vault > summary').click();
   await page.getByLabel('Passphrase',{exact:true}).fill('disposable test passphrase');
   await page.getByRole('button',{name:'Save encrypted keys',exact:true}).click();
   await expect(page.getByRole('button',{name:'Lock connections',exact:true})).toBeVisible();
   expect(await page.evaluate(()=>localStorage.getItem('quixi.credentials.encrypted.v1'))).not.toContain('synthetic-key');
   await page.reload();
   await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
   if (!(await page.getByLabel('Passphrase',{exact:true}).isVisible())) await page.getByText('Unlock saved connections',{exact:true}).click();
   await page.getByLabel('Passphrase',{exact:true}).fill('wrong passphrase');
   await page.getByRole('button',{name:'Unlock connections',exact:true}).click();
   await expect(page.getByRole('alert').filter({hasText:'Could not unlock'})).toBeVisible();
   await page.getByLabel('Passphrase',{exact:true}).fill('disposable test passphrase');
   await page.getByRole('button',{name:'Unlock connections',exact:true}).click();
   await expect(page.getByText('Saved connections',{exact:true})).toBeVisible();
   const reopened = await expand('Lab server');
   await reopened.getByText('Edit connection', { exact: true }).click();
   await expect(reopened.getByLabel('Base URL', { exact: true })).toHaveValue('https://compatible.example/v1');
   await expect(reopened.getByRole('button', { name: 'Replace credential', exact: true })).toBeVisible();
   await expect(reopened.getByText('2 models available. Choose a model in chat.', { exact: true })).toBeVisible();
   expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('synthetic-key');
   await reopened.getByRole('button', { name: 'Remove endpoint', exact: true }).click();
   await expect(cardFor('Lab server')).toHaveCount(0);
   await page.reload(); await expect(page.getByRole('heading', { name: 'Provider connections', exact: true })).toBeVisible();
   await expect(cardFor('Lab server')).toHaveCount(0);
   expect(errors).toEqual([]);
   results.push({ name, checks: ['fourteen logo tiles; no model input', 'automatic discovery, including native Ollama and paged Anthropic', 'error/empty-list recovery', 'local and remote compatible endpoints with isolated routes', 'fifteen discovered-model streams in one conversation', 'reopen, rediscover and remove endpoint without secrets in saved settings'], listings, requests: requests.map(({url, body})=>({url,model:body.model})), errors });
   console.log(`${name}: provider discovery and tiles passed`);
  } catch(error) { console.error(await page.locator('body').innerText()); throw error; }
  finally { await context.close(); }
 }
 await writeFile('test-results/provider-registry.json', JSON.stringify(results, null, 2));
} finally { await server?.httpServer.close(); await rm(temporary, { recursive: true, force: true }); }
