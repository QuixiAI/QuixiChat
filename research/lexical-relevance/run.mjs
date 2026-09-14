/** Plan 07 user relevance study, runner: commits the authored corpus into a
 * canonical archive through the production CanonicalRepository, drains the
 * production SearchRepository indexer over the hash-verified pinned SQLite
 * WASM (same engine the storage worker ships), and runs every judged query
 * through the product search operation in Exact and Best modes. Chunk hits
 * collapse to their message (and, for thread-level judgments, to their
 * thread) before the judged metrics are computed with the definitions from
 * perf/retrieval: Recall@k over judged relevant items and MRR of the first
 * relevant item, macro-averaged per category.
 *
 * Mechanical invariants that must hold for the study to be trustworthy:
 * - the indexer reaches state ready with zero pending sources;
 * - Best (no semantic runtime enrolled) reports modeUsed "best_lexical";
 * - every quoted-phrase query whose words exist in the corpus retrieves its
 *   judged target within the top five (this is the "quoting what I wrote
 *   finds it" user contract, and the regression this harness guards);
 * - the two negative-control queries retrieve nothing.
 *
 *   node --experimental-transform-types research/lexical-relevance/run.mjs
 */
import { createHash, randomUUID } from "node:crypto";
import { platform, release, arch } from "node:os";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import initialize from "../../packages/storage/sqlite/dist/sqlite3.mjs";
import { CanonicalRepository } from "../../packages/storage/src/worker/canonical/index.ts";
import { SearchRepository } from "../../packages/storage/src/worker/search/index.ts";
import { threads, importSources, queries } from "./corpus.mjs";

const root = resolve(import.meta.dirname, "../..");
const output = resolve(root, "docs/validation/results/lexical-relevance.json");
const PAGE = 50;
const TOP = 10;

const wasm = await readFile(new URL("../../packages/storage/sqlite/dist/sqlite3.wasm", import.meta.url));
const manifest = JSON.parse(await readFile(new URL("../../packages/storage/sqlite/artifacts.json", import.meta.url), "utf8"));
const wasmSha = createHash("sha256").update(wasm).digest("hex");
assert.equal(wasmSha, manifest.artifacts["sqlite3.wasm"].sha256);
(globalThis).sqlite3ApiConfig = { disable: { vfs: { opfs: true, "opfs-wl": true } } };
const sqlite = (await initialize({
  instantiateWasm: async (imports, success) => {
    const result = await WebAssembly.instantiate(wasm, imports);
    success(result.instance, result.module);
  },
  print: () => {},
  printErr: () => {},
})) ;

/** Deterministic ids so the corpus and its judgments map stably onto records. */
const uuid = (key) => {
  // Deterministic but shaped as the v4 ids the model validation requires.
  const raw = createHash("sha256").update(`quixi-lexical-relevance-v1:${key}`).digest("hex").slice(0, 32);
  const hex = `${raw.slice(0, 12)}4${raw.slice(13, 16)}${"89ab"[parseInt(raw[16], 16) % 4]}${raw.slice(17)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

/** No blob sources: the corpus is inline text only. */
class NoBlobs {
  async beginVerifiedRead() { throw new Error("The relevance corpus stores no blob sources."); }
  async openRead() { throw new Error("The relevance corpus stores no blob sources."); }
  sliceRead() { throw new Error("The relevance corpus stores no blob sources."); }
  readChunk() { throw new Error("The relevance corpus stores no blob sources."); }
  acknowledge() {}
  async discard() { return false; }
  peakRange = 0;
}

const db = new sqlite.oo1.DB(`lexical-relevance-${randomUUID()}.sqlite3`, "c");
const canonical = new CanonicalRepository(db, { assertBlobAvailable: () => {} });
canonical.migrate();
const search = new SearchRepository(db, new NoBlobs());
search.initialize();

let clock = 1700000000000;
const commit = (kind, payload) => {
  const mutation = { version: 1, operationId: randomUUID(), kind, recordedAt: clock, payload };
  canonical.commit({ transactionId: randomUUID(), mutations: [mutation], expectedThreadRevisions: [], stagedBlobIds: [] });
};

const importIds = new Map();
for (const source of importSources) {
  const sourceId = uuid(`source:${source.key}`);
  importIds.set(source.key, sourceId);
  commit("RegisterImportSource", {
    source: {
      id: sourceId, provider: source.provider, method: source.method, sourceThreadId: null, sourceUrl: null,
      importerName: source.importerName, importerVersion: source.importerVersion, sourceFormatVersion: null,
      sourceFingerprint: null, importedAt: clock,
    },
    rawObjects: [],
  });
}

const messageIds = new Map(); // "thread/mN" -> message id
const threadIdsByKey = new Map(); // thread key -> thread id
const threadMessageIds = new Map(); // thread key -> [message ids]
let userMessages = 0, assistantMessages = 0;
for (const thread of threads) {
  const threadId = uuid(`thread:${thread.key}`), contextId = uuid(`context:${thread.key}`);
  threadIdsByKey.set(thread.key, threadId);
  commit("CreateThread", {
    thread: { id: threadId, workspaceId: uuid(`workspace:${thread.key}`), createdAt: clock, recordedAt: clock, systemPrompt: null, preferredRoute: null, importSourceId: thread.importSource ? importIds.get(thread.importSource) ?? null : null },
    context: { id: contextId, threadId, previousId: null, version: 1, systemPrompt: null, preferredRoute: null, recordedAt: clock },
    state: { threadId, title: thread.title, tags: thread.tags, pinned: false, archived: false, activeLeafMessageId: null, contextSnapshotId: contextId, routingProfile: null, revision: 0 },
  });
  const ids = [];
  let parent = null;
  for (const message of thread.messages) {
    const messageId = uuid(`message:${thread.key}/${message.key}`), partId = uuid(`part:${thread.key}/${message.key}`);
    clock += 60_000;
    if (message.role === "user") {
      commit("CreateMessage", {
        message: { id: messageId, threadId, parentId: parent, role: "user", createdAt: clock, recordedAt: clock, generationId: null, editedFromMessageId: null, partCount: 1, sealed: true },
        parts: [{ id: partId, messageId, order: 0, kind: "Text", data: { text: message.text } }],
      });
      userMessages += 1;
    } else {
      const generationId = uuid(`generation:${thread.key}/${message.key}`);
      commit("CreateGeneration", {
        generation: {
          id: generationId, threadId, parentMessageId: parent, outputMessageId: messageId, contextSnapshotId: contextId,
          provider: thread.importSource === "claude" ? "anthropic" : "openai", providerAccountId: "relevance-study",
          model: thread.importSource === "claude" ? "claude-study" : "gpt-study", parameters: {}, status: "complete",
          createdAt: clock, recordedAt: clock, completedAt: clock, tokensIn: null, tokensOut: null, cachedTokens: null,
          estimatedCost: null, reportedCost: null, lastSequence: 0, rawResponseId: null, compatibility: [],
        },
        output: { id: messageId, threadId, parentId: parent, role: "assistant", createdAt: clock, recordedAt: clock, generationId, editedFromMessageId: null, partCount: 1, sealed: true },
        parts: [{ id: partId, messageId, order: 0, kind: "Text", data: { text: message.text } }],
      });
      assistantMessages += 1;
    }
    messageIds.set(`${thread.key}/${message.key}`, messageId);
    ids.push(messageId);
    parent = messageId;
  }
  threadMessageIds.set(thread.key, ids);
}

// Drain the production indexer.
let status;
for (let i = 0; i < 5000; i++) {
  status = await search.advance({ maxChunks: 32 });
  if (status.pendingSources === 0) break;
}
assert.equal(status.state, "ready", "indexer must reach ready");
assert.equal(status.pendingSources, 0, "every corpus source must be indexed");
const indexedChunks = status.indexedChunks;

/** Collapse ranked chunk hits to messages (and threads), keeping first rank. */
const runQuery = (text, mode) => {
  const result = search.search({ query: text, mode, filters: {}, page: { maxItems: PAGE, maxBytes: 1_000_000, cursor: null } });
  // Chunk hits collapse to their message; title hits (null messageId, set
  // threadId) collapse straight to their thread. First appearance wins.
  const messageRank = new Map();
  const threadRank = new Map();
  for (const item of result.items) {
    if (item.messageId && !messageRank.has(item.messageId)) messageRank.set(item.messageId, messageRank.size + 1);
    if (item.threadId && !threadRank.has(item.threadId)) threadRank.set(item.threadId, threadRank.size + 1);
  }
  return { modeUsed: result.modeUsed, retrieved: result.items.length, messageRank, threadRank };
};

const judged = (query) => {
  // Thread-level categories (question, title) count any hit in the judged
  // thread; message-level categories require the judged message itself.
  const threadLevel = query.category === "question" || query.category === "title";
  const relevant = new Set();
  for (const entry of query.relevant) {
    if (threadLevel) {
      if (entry.includes("/")) {
        const message = messageIds.get(entry) ?? assert.fail(`unknown message key ${entry}`);
        for (const [key, ids] of threadMessageIds) if (ids.includes(message)) relevant.add(threadIdsByKey.get(key));
      } else relevant.add(threadIdsByKey.get(entry) ?? assert.fail(`unknown thread key ${entry}`));
    } else {
      relevant.add(messageIds.get(entry) ?? assert.fail(`unknown message key ${entry}`));
    }
  }
  return { threadLevel, relevant };
};

const report = {
  status: "running", measuredAt: new Date().toISOString(),
  scope: "User relevance study of the production lexical ranking (FTS5 BM25 through the shipped SearchRepository) over an authored synthetic conversational corpus with constructed judgments; no semantic runtime is enrolled, so Best is best_lexical.",
  environment: { platform: platform(), release: release(), arch: arch(), osVersion: platform() === "darwin" ? execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim() : release(), node: process.version, sqliteWasmSha256: wasmSha },
  corpus: {
    threads: threads.length, userMessages, assistantMessages, indexedChunks,
    sha256: createHash("sha256").update(JSON.stringify({ threads, importSources })).digest("hex"),
    queriesSha256: createHash("sha256").update(JSON.stringify(queries)).digest("hex"),
    judgments: { messageLevel: queries.filter((q) => q.category !== "question" && q.category !== "title").length, threadLevel: queries.filter((q) => q.category === "question" || q.category === "title").length },
    page: PAGE, top: TOP,
  },
  modes: {}, checks: [],
};

for (const mode of ["exact", "best"]) {
  const rows = [];
  for (const query of queries) {
    const { relevant, threadLevel } = judged(query);
    const { modeUsed, retrieved, messageRank, threadRank } = runQuery(query.query, mode);
    const ranking = threadLevel ? threadRank : messageRank;
    const hits = [...ranking.entries()].filter(([id]) => relevant.has(id)).map(([, rank]) => rank).sort((a, b) => a - b);
    rows.push({
      key: query.key, category: query.category, query: query.query, note: query.note,
      judgedRelevant: relevant.size, retrieved, modeUsed,
      firstRelevantRank: hits[0] ?? null,
      recall: { 1: hits.filter((rank) => rank <= 1).length / Math.max(1, relevant.size), 5: hits.filter((rank) => rank <= 5).length / Math.max(1, relevant.size), 10: hits.filter((rank) => rank <= TOP).length / Math.max(1, relevant.size) },
      mrr: hits[0] ? 1 / hits[0] : 0,
    });
  }
  const scored = rows.filter((row) => row.judgedRelevant > 0); // negative controls are checks, not means
  const macro = (pick) => scored.reduce((sum, row) => sum + pick(row), 0) / scored.length;
  const categories = {};
  for (const category of ["phrase", "keywords", "question", "title", "code"]) {
    const subset = rows.filter((row) => row.category === category && row.judgedRelevant > 0);
    categories[category] = {
      queries: subset.length,
      recallAt1: +(subset.reduce((s, r) => s + r.recall[1], 0) / subset.length).toFixed(4),
      recallAt5: +(subset.reduce((s, r) => s + r.recall[5], 0) / subset.length).toFixed(4),
      recallAt10: +(subset.reduce((s, r) => s + r.recall[10], 0) / subset.length).toFixed(4),
      mrr: +(subset.reduce((s, r) => s + r.mrr, 0) / subset.length).toFixed(4),
    };
  }
  report.modes[mode] = {
    modeUsed: rows[0].modeUsed,
    overall: { recallAt1: +macro((r) => r.recall[1]).toFixed(4), recallAt5: +macro((r) => r.recall[5]).toFixed(4), recallAt10: +macro((r) => r.recall[10]).toFixed(4), mrr: +macro((r) => r.mrr).toFixed(4) },
    categories,
    rows,
  };
}

// Mechanical invariants.
const exact = report.modes.exact, best = report.modes.best;
assert.equal(exact.modeUsed, "exact");
assert.equal(best.modeUsed, "best_lexical");
const phraseRows = exact.rows.filter((row) => row.category === "phrase" && row.judgedRelevant > 0);
assert.equal(phraseRows.length, 11, "eleven positive phrase queries are authored");
for (const row of phraseRows) assert.equal(row.recall[5], 1, `phrase query must find its target in the top five: ${row.query} (first hit rank ${row.firstRelevantRank})`);
const keywordRows = exact.rows.filter((row) => row.category === "keywords");
for (const row of keywordRows) assert.equal(row.recall[5], 1, `keyword query must find its target in the top five: ${row.query} (first hit rank ${row.firstRelevantRank})`);
for (const row of exact.rows.filter((r) => r.key === "p10" || r.key === "q12")) assert.equal(row.retrieved, 0, `negative control must retrieve nothing: ${row.key}`);
for (const row of best.rows.filter((r) => r.key === "p10" || r.key === "q12")) assert.equal(row.retrieved, 0, `negative control must retrieve nothing: ${row.key}`);

report.checks.push("the indexer reaches ready with zero pending sources over the whole corpus");
report.checks.push(`every positive quoted-phrase query retrieves its judged target within the top five in Exact (${phraseRows.length} of ${phraseRows.length})`);
report.checks.push(`every keyword query retrieves its judged target within the top five in Exact (${keywordRows.length} of ${keywordRows.length})`);
report.checks.push("both negative-control queries retrieve nothing in Exact and Best");
report.checks.push('Best without a semantic runtime reports modeUsed "best_lexical"');

await search.close();
db.close();
report.status = "passed";
await mkdir(resolve(root, "docs/validation/results"), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + "\n");

const table = (mode) => {
  const lines = [`| ${mode} | R@1 | R@5 | R@10 | MRR |`, "| --- | --- | --- | --- | --- |"];
  for (const [category, value] of Object.entries(report.modes[mode].categories)) lines.push(`| ${category} | ${value.recallAt1} | ${value.recallAt5} | ${value.recallAt10} | ${value.mrr} |`);
  const all = report.modes[mode].overall;
  lines.push(`| overall | ${all.recallAt1} | ${all.recallAt5} | ${all.recallAt10} | ${all.mrr} |`);
  return lines.join("\n");
};
console.log(table("exact"));
console.log();
console.log(table("best"));
console.log(`\nwrote ${output}`);
