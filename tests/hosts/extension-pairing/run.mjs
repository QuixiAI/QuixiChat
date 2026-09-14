/** Plan 11/05 desktop extension-pairing proof, runner: builds the proof page
 * and the native binary, then plays the browser extension over the loopback
 * relay with plain HTTP (a Chrome-extension Origin) against the production
 * desktop host running in the macOS WKWebView. The page asserts the host
 * surface and the staged bytes; this runner asserts the relay's admission
 * rules and the versioned protocol replies.
 *
 *   node tests/hosts/extension-pairing/run.mjs [--skip-build]
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { platform, release, arch } from 'node:os';
import { resolve } from 'node:path';

const here = import.meta.dirname, root = resolve(here, '../../..');
const skipBuild = process.argv.includes('--skip-build');
const binary = resolve(root, 'target/debug/quixi-extension-pairing-proof');
const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const report = {
  status: 'running', startedAt: new Date().toISOString(), sourceSha256: {}, commands: [],
  environment: { platform: platform(), release: release(), arch: arch(), osVersion: platform() === 'darwin' ? execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() : release(), node: process.version },
  scope: 'The production desktop host and WebView receive extension transfers over the native loopback relay; the runner is the extension (plain HTTP with an extension Origin). No real provider or browser profile is involved.',
  native: null, checks: [], probes: null,
};
const output = resolve(root, 'test-results/extension-pairing.json');
let child = null, stdout = '', stderr = '';
const save = async () => { await mkdir(resolve(root, 'test-results'), { recursive: true }); await writeFile(output, JSON.stringify(report, null, 2) + '\n'); };
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** One bounded HTTP/1.1 exchange with the relay. */
const exchange = (port, method, path, { origin = EXTENSION_ORIGIN, body = null, contentType = 'application/json', timeoutMs = 60_000 } = {}) => new Promise((done, fail) => {
  const payload = body === null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const headers = { Host: `127.0.0.1:${port}` };
  if (origin !== null) headers.Origin = origin;
  if (payload !== null) { headers['Content-Type'] = contentType; headers['Content-Length'] = String(payload.length); }
  const started = Date.now();
  const call = request({ host: '127.0.0.1', port, method, path, headers, timeout: timeoutMs }, (response) => {
    const chunks = [];
    response.on('data', (chunk) => chunks.push(chunk));
    response.on('end', () => done({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8'), ms: Date.now() - started }));
  });
  call.on('timeout', () => { call.destroy(new Error(`relay ${method} ${path} timed out after ${timeoutMs} ms`)); });
  call.on('error', fail);
  if (payload !== null) call.write(payload);
  call.end();
});

async function main() {
  if (platform() !== 'darwin') throw new Error('The native side of this proof runs the macOS Tauri WebView.');
  for (const file of ['packages/core/src/contracts/extension-bridge.ts', 'packages/core/src/contracts/extension-import.ts', 'apps/desktop/src/host/index.ts', 'apps/desktop/src/host/extension-bridge.ts', 'apps/desktop/src-tauri/src/host/extension_server.rs', 'apps/desktop/src-tauri/src/host/mod.rs', 'apps/desktop/src-tauri/src/host/files.rs', 'tests/hosts/extension-pairing/index.ts', 'tests/hosts/extension-pairing/native.rs', 'tests/hosts/extension-pairing/run.mjs'])
    report.sourceSha256[file] = digest(await readFile(resolve(root, file)));
  if (!skipBuild) {
    await must(['node_modules/.bin/tsc', '--noEmit', '-p', 'tests/hosts/extension-pairing/tsconfig.json']);
    await must(['node', 'tests/hosts/extension-pairing/build.mjs']);
    await must(['cargo', 'build', '--locked', '-p', 'quixi-desktop', '--bin', 'quixi-extension-pairing-proof', '--features', 'extension-pairing-proof']);
  }
  report.binarySha256 = digest(await readFile(binary));
  const profile = randomUUID();
  child = spawn(binary, [], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, QUIXI_PAIRING_PROOF_PROFILE: profile } });
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const exit = new Promise((done) => child.on('close', done));
  const line = async (prefix, timeoutMs = 120_000, accept = () => true) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = stdout.split('\n').find((value) => value.startsWith(prefix) && accept(value.slice(prefix.length)));
      if (found) return found.slice(prefix.length);
      if (Date.now() > deadline) throw new Error(`${prefix}… not observed within ${timeoutMs} ms; stderr: ${stderr.slice(-800)}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  };
  const ready = JSON.parse(await line('QUIXI_PAIRING_CHECKPOINT=', 120_000, (value) => {
    try { return JSON.parse(value).detail?.origin !== undefined; } catch { return false; }
  }));
  const detail = ready.detail ?? {};
  const port = Number(new URL(detail.origin).port);
  if (!(port > 0)) throw new Error(`The page did not report a loopback origin: ${JSON.stringify(ready)}`);
  const pairingCode = String(detail.pairingCode);
  report.native = { profile, origin: detail.origin, pairingCodeShape: 'six digits' };

  const replies = [];
  /** One bounded exchange with /poll; the server holds an empty poll for up
   * to 20 s, so one empty cycle is itself an observation window. */
  const pollOnce = async () => {
    const response = await exchange(port, 'GET', '/poll');
    if (response.status !== 200) throw new Error(`poll answered ${response.status}: ${response.body}`);
    const batch = JSON.parse(response.body);
    if (!Array.isArray(batch)) throw new Error(`poll answered a non-array: ${response.body}`);
    if (batch.length > 0) replies.push(...batch);
    return batch;
  };
  const pollFor = async (predicate, label, timeoutMs = 60_000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = replies.find(predicate);
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`${label} not replied within ${timeoutMs} ms; have ${JSON.stringify(replies.slice(-6))}`);
      await pollOnce();
    }
  };
  const message = async (value) => {
    const response = await exchange(port, 'POST', '/message', { body: value });
    if (response.status !== 202) throw new Error(`message ${value.kind} answered ${response.status}: ${response.body}`);
  };
  const bundle = (bundleId, bytes, name) => ({ version: 1, bundleId, provider: 'openai', method: 'extension', extractor: { name: 'pairing-proof', version: '1.0.0', source: 'page_extraction' }, sourceFormatVersion: 'chatgpt-web-conversation-observed-2026-v1', capturedAt: Date.now(), file: { name, mediaType: 'application/json', byteLength: bytes.byteLength, sha256: digest(bytes) }, discovered: { conversations: 2, attachments: 0, unavailableAttachments: 0 }, sourceUrl: 'https://chatgpt.com', checkpoint: { cursor: null, sinceUpdateTime: null } });

  // 1. Relay admission, before any transfer state exists: only extension
  //    origins may talk to the relay. These probes must also finish before
  //    the page's final dispose stops the relay.
  const probes = {};
  {
    const webOrigin = await exchange(port, 'POST', '/message', { origin: 'https://chatgpt.com', body: { channel: 'quixi-extension-import', version: 1, kind: 'resume', offerId: randomUUID(), pairingCode } });
    const noOrigin = await exchange(port, 'GET', '/poll', { origin: null });
    const unknownRoute = await exchange(port, 'GET', '/nope', {});
    const preflight = await exchange(port, 'OPTIONS', '/message', {});
    const oversized = await exchange(port, 'POST', '/message', { body: Buffer.alloc(513 * 1024, 32), contentType: 'application/json' });
    const foreign = await exchange(port, 'POST', '/message', { body: { channel: 'other', version: 1 } });
    if (webOrigin.status !== 403) throw new Error(`web origin answered ${webOrigin.status}`);
    if (noOrigin.status !== 403) throw new Error(`missing origin answered ${noOrigin.status}`);
    if (unknownRoute.status !== 404) throw new Error(`unknown route answered ${unknownRoute.status}`);
    if (preflight.status !== 204 || preflight.headers['access-control-allow-origin'] !== EXTENSION_ORIGIN || preflight.headers['access-control-allow-headers'] !== 'content-type') throw new Error(`preflight answered ${preflight.status} ${JSON.stringify(preflight.headers)}`);
    if (oversized.status !== 413) throw new Error(`oversized body answered ${oversized.status}`);
    if (foreign.status !== 400) throw new Error(`foreign channel answered ${foreign.status}`);
    Object.assign(probes, { webOrigin: webOrigin.status, missingOrigin: noOrigin.status, unknownRoute: unknownRoute.status, preflight: 204, oversizedBody: oversized.status, foreignChannel: foreign.status });
  }
  report.probes = probes;
  report.checks.push('the relay admits only extension origins (403 otherwise), only its two routes (404), CORS preflights for the extension origin, and refuses oversized or foreign-protocol bodies (413/400)');

  // 2. A wrong pairing code is refused before anything is staged.
  const wrongId = randomUUID();
  await message({ channel: 'quixi-extension-import', version: 1, kind: 'offer', offerId: wrongId, pairingCode: '000000', bundle: bundle(randomUUID(), Buffer.alloc(16, 7), 'wrong-code.json') });
  const wrong = await pollFor((reply) => reply.offerId === wrongId && reply.kind === 'rejected', 'wrong-code rejection');
  if (!String(wrong.reason).includes('pairing code')) throw new Error(`wrong-code rejection reason: ${wrong.reason}`);
  report.checks.push('an offer with the wrong pairing code is rejected with a readable reason and nothing is staged');

  // 3. An unsolicited chunk for an unknown offer is ignored: one empty poll
  //    cycle (the server holds it up to 20 s) sees no reply for it.
  const strayId = randomUUID();
  await message({ channel: 'quixi-extension-import', version: 1, kind: 'chunk', offerId: strayId, sequence: 0, offset: 0, bytesBase64: Buffer.alloc(64, 1).toString('base64'), final: false });
  {
    const strayDeadline = Date.now() + 25_000;
    for (;;) {
      const batch = await pollOnce();
      if (batch.some((reply) => reply.offerId === strayId)) throw new Error('an unsolicited chunk must be ignored');
      if (Date.now() > strayDeadline) break;
    }
  }
  report.checks.push('a chunk for an unknown offer is ignored without a reply');

  // 4. A paired 300,000-byte bundle transfers in 96 KiB chunks (each split
  //    into two native 64 KiB writes) with acknowledgements and digests.
  const mainId = randomUUID();
  const bytes = randomBytes(300_000);
  await message({ channel: 'quixi-extension-import', version: 1, kind: 'offer', offerId: mainId, pairingCode, bundle: bundle(randomUUID(), bytes, 'pairing-proof.json') });
  const accepted = await pollFor((reply) => reply.offerId === mainId && reply.kind === 'accepted', 'main acceptance');
  if (accepted.maxChunkBytes !== 262_144 || accepted.maxInFlight !== 4) throw new Error(`unexpected transfer bounds: ${JSON.stringify(accepted)}`);
  const CHUNK = 96 * 1024;
  let acked = 0;
  for (let offset = 0; offset < bytes.byteLength; offset += CHUNK) {
    const end = Math.min(bytes.byteLength, offset + CHUNK);
    await message({ channel: 'quixi-extension-import', version: 1, kind: 'chunk', offerId: mainId, sequence: offset / CHUNK, offset, bytesBase64: bytes.subarray(offset, end).toString('base64'), final: end === bytes.byteLength });
    const ack = await pollFor((reply) => reply.offerId === mainId && reply.kind === 'ack' && reply.committedOffset === end, `ack at ${end}`);
    acked = ack.committedOffset;
  }
  if (acked !== bytes.byteLength) throw new Error(`committed ${acked} of ${bytes.byteLength}`);
  await pollFor((reply) => reply.offerId === mainId && reply.kind === 'staged', 'staged reply');
  report.checks.push(`a paired 300,000-byte bundle transfers in 96 KiB protocol chunks (two native 64 KiB writes each) with per-chunk acknowledgements and is verified and staged by digest`);
  const imported = await pollFor((reply) => reply.offerId === mainId && reply.kind === 'imported', 'imported reply');
  if (imported.outcome !== 'complete') throw new Error(`imported outcome: ${JSON.stringify(imported)}`);
  report.checks.push('the reported import outcome reaches the extension as imported/complete after the page read the staged bytes back through the native file surface');

  // 5. The extension can cancel a started transfer.
  const cancelId = randomUUID();
  const cancelBytes = Buffer.alloc(5_000, 3);
  await message({ channel: 'quixi-extension-import', version: 1, kind: 'offer', offerId: cancelId, pairingCode, bundle: bundle(randomUUID(), cancelBytes, 'cancel-proof.json') });
  await pollFor((reply) => reply.offerId === cancelId && reply.kind === 'accepted', 'cancel acceptance');
  await message({ channel: 'quixi-extension-import', version: 1, kind: 'chunk', offerId: cancelId, sequence: 0, offset: 0, bytesBase64: cancelBytes.subarray(0, 4_096).toString('base64'), final: false });
  await pollFor((reply) => reply.offerId === cancelId && reply.kind === 'ack' && reply.committedOffset === 4_096, 'cancel-flow ack');
  await message({ channel: 'quixi-extension-import', version: 1, kind: 'cancel', offerId: cancelId, reason: 'Cancelled by the proof extension.' });
  const cancelled = await pollFor((reply) => reply.offerId === cancelId && reply.kind === 'failed', 'cancellation reply');
  if (!String(cancelled.reason).includes('extension cancelled')) throw new Error(`cancellation reason: ${cancelled.reason}`);
  report.checks.push('the extension cancelling mid-transfer fails the transfer with the cancellation reason and stages nothing further');

  const final = JSON.parse(await line('QUIXI_PAIRING_REPORT=', 180_000));
  report.native.result = final;
  if (!final.webview.success) throw new Error(`native page failed: ${JSON.stringify(final.webview.error ?? 'unknown')}`);
  report.checks.push(...final.webview.checks.map((check) => `native: ${check}`));
  const code = await exit;
  report.exitCode = code;
  if (code !== 0) throw new Error(`proof binary exited ${code}: ${stderr.slice(-800)}`);
  report.status = 'passed';
}

async function must(argv, timeout = 900_000) {
  const started = new Date().toISOString();
  const result = await new Promise((done) => {
    const child = spawn(argv[0], argv.slice(1), { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('close', (exitCode) => { clearTimeout(timer); done({ exitCode, stderr }); });
  });
  report.commands.push({ argv: argv.map((value) => value.replace(root, '.')), startedAt: started, completedAt: new Date().toISOString(), exitCode: result.exitCode, stderr: result.stderr.slice(-4000) });
  if (result.exitCode !== 0) throw new Error(`${argv.join(' ')} exited ${result.exitCode}\n${result.stderr.slice(-2000)}`);
}

try {
  await main();
} catch (error) {
  report.status = 'failed';
  report.childOutput = stdout.split('\n').slice(-30);
  report.childStderr = stderr.slice(-2000);
  report.error = String(error?.stack ?? error);
  console.error(report.error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await save();
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, probes: report.probes }, null, 1));
}
