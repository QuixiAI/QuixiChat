import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const APP_URL = process.env.QUIXI_APP_URL ?? "http://127.0.0.1:5173/";
const OUT_DIR = path.resolve(process.cwd(), "test-results/ux-live");
const MODE = process.argv.includes("--local") || process.argv.includes("--ollama") ? "local" : "mock";
const LOCAL_URL = process.env.LOCAL_URL ?? process.env.OLLAMA_URL ?? "http://localhost:11434/v1";
const LOCAL_MODEL = process.env.LOCAL_MODEL ?? process.env.OLLAMA_MODEL ?? "";
const LOCAL_PROMPT =
  process.env.LOCAL_PROMPT ??
  process.env.OLLAMA_PROMPT ??
  "Write a 3-line Rust hello world function and one sentence explaining it.";

fs.mkdirSync(OUT_DIR, { recursive: true });

async function isReachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureDevServer() {
  if (await isReachable(APP_URL)) {
    return { close: async () => {} };
  }
  console.log(`[ux] Starting web dev server at ${APP_URL}...`);
  const child = spawn("npm", ["run", "dev"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (await isReachable(APP_URL)) {
      return {
        close: async () => {
          child.kill("SIGTERM");
        },
      };
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill("SIGTERM");
  throw new Error(`Dev server did not become reachable at ${APP_URL} within 25s.`);
}

function startMockOllama() {
  let requestCount = 0;
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.url === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            object: "list",
            data: [{ id: "qwen4:mock-reasoning", object: "model", owned_by: "library" }],
          }),
        );
        return;
      }
      if (req.url === "/v1/chat/completions" && req.method === "POST") {
        const turn = ++requestCount;
        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });
        req.on("end", () => {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });
          // 120 reasoning chunks + answer chunks -> exercises coalescing & >64 parts
          const reasoningCount = turn === 1 ? 120 : 12;
          const reasoningTokens = Array.from(
            { length: reasoningCount },
            (_, i) => `Step ${i + 1}: checking graph heuristic invariant. `,
          );
          const answerTokens =
            turn === 1
              ? [
                  "Here is a clean A* implementation in Rust:\n\n```rust\n",
                  "use std::collections::{BinaryHeap, HashMap};\n",
                  "use std::cmp::Reverse;\n\n",
                  "pub fn astar() -> Option<Vec<usize>> {\n",
                  "    Some(vec![0, 1, 2])\n",
                  "}\n```\n\n",
                  "Uses a min-heap via `Reverse` for O(E log V) search.",
                ]
              : [
                  "Edited response verified:\n\n```rust\n",
                  "pub fn dijkstra() -> usize { 42 }\n",
                  "```\n\nRegenerated cleanly from inline prompt edit.",
                ];
          const all = [
            ...reasoningTokens.map((t) => ({ reasoning: t })),
            ...answerTokens.map((t) => ({ content: t })),
          ];
          let idx = 0;
          const interval = setInterval(() => {
            if (idx < all.length) {
              const delta = all[idx++];
              const payload = {
                id: `chatcmpl-mock-${turn}`,
                object: "chat.completion.chunk",
                created: Math.floor(Date.now() / 1000),
                model: "qwen4:mock-reasoning",
                choices: [{ index: 0, delta, finish_reason: null }],
              };
              res.write(`data: ${JSON.stringify(payload)}\n\n`);
            } else {
              clearInterval(interval);
              const fin = {
                id: `chatcmpl-mock-${turn}`,
                object: "chat.completion.chunk",
                created: Math.floor(Date.now() / 1000),
                model: "qwen4:mock-reasoning",
                choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
                usage: {
                  prompt_tokens: 16,
                  completion_tokens: all.length,
                  total_tokens: 16 + all.length,
                },
              };
              res.write(`data: ${JSON.stringify(fin)}\n\n`);
              res.write("data: [DONE]\n\n");
              res.end();
            }
          }, 25);
          res.on("close", () => clearInterval(interval));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/v1` });
    });
  });
}

async function connectLocalAndReload(page, endpointUrl) {
  await page.goto(APP_URL, { waitUntil: "networkidle" });
  const providersBtn = page.getByRole("button", { name: /^Providers$/i }).first();
  if (await providersBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await providersBtn.click();
  }
  const localTile = page.getByText(/Local \/ Custom/i).first();
  await localTile.waitFor({ state: "visible", timeout: 10_000 });
  await localTile.click();

  const urlInput = page.locator('input[name="baseUrl"]:visible, input[type="url"]:visible').first();
  await urlInput.waitFor({ state: "visible", timeout: 10_000 });
  await urlInput.fill(endpointUrl);
  await page.getByRole("button", { name: /^Connect$|^Save and connect$/i }).first().click();
  await page.getByText(/Connected/i).first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});

  // Verify auto-reconnect across reload
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const composer = page.locator("textarea").first();
  if (!(await composer.isVisible().catch(() => false))) {
    const openChatBtn = page
      .getByRole("button", { name: /New conversation|Open chat|Start chatting/i })
      .first();
    if (await openChatBtn.isVisible().catch(() => false)) {
      await openChatBtn.click();
    }
  }
  await composer.waitFor({ state: "visible", timeout: 10_000 });
  const modelText = await page
    .locator("select")
    .first()
    .evaluate((s) => s.options[s.selectedIndex]?.text ?? "")
    .catch(() => "");
  if (!modelText) {
    throw new Error("Local provider did not auto-reconnect after page reload.");
  }
  console.log(`[ux] Auto-reconnected after reload -> model: ${modelText}`);
  return composer;
}

async function runMockSuite(browser) {
  console.log("\n=== QuixiChat Live UX Verification (Mock Ollama, 120 reasoning chunks) ===");
  const { server, url } = await startMockOllama();
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(`[pageerror] ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`[console.error] ${msg.text()}`);
  });

  try {
    const composer = await connectLocalAndReload(page, url);

    // 1. Shift+Enter inserts newline without sending
    await composer.click();
    await composer.type("line one");
    await composer.press("Shift+Enter");
    await composer.type("implement a* in rust");
    const draftBeforeSend = await composer.inputValue();
    if (!draftBeforeSend.includes("\n")) {
      throw new Error(`Shift+Enter did not insert newline: ${JSON.stringify(draftBeforeSend)}`);
    }

    // 2. Enter sends immediately and clears draft
    const t0 = Date.now();
    await composer.press("Enter");
    await page.waitForTimeout(150);
    const draftAfterSend = await composer.inputValue();
    if (draftAfterSend !== "") {
      throw new Error(`Composer draft did not clear immediately on send: ${JSON.stringify(draftAfterSend)}`);
    }

    // 3. Expand Thinking... mid-stream and verify it stays open past 64+ parts
    const reasoningSummary = page.locator(".quixi-reasoning summary").first();
    await reasoningSummary.waitFor({ state: "visible", timeout: 10_000 });
    await reasoningSummary.click();
    console.log(`[ux] Expanded Thinking… at +${Date.now() - t0}ms`);

    await page.waitForTimeout(800);
    const mid = await page.evaluate(() => {
      const d = document.querySelector(".quixi-reasoning");
      return {
        open: d?.hasAttribute("open") ?? false,
        summary: d?.querySelector("summary")?.textContent?.trim(),
        len: d?.textContent?.length ?? 0,
        viewSourceVisible: Array.from(
          document.querySelectorAll(".quixi-reasoning .part-source, .user-bubble .part-source"),
        ).some((el) => getComputedStyle(el).display !== "none"),
      };
    });
    console.log("[ux] Mid-stream state:", mid);
    if (!mid.open) throw new Error("Thinking… collapsed mid-stream.");
    if (mid.viewSourceVisible) throw new Error("View source is visible inside reasoning/user bubble.");

    // 4. Wait for completion
    await page.waitForFunction(
      () => {
        const status = document.querySelector(".generation-status")?.textContent ?? "";
        return !status.includes("Response in progress") && document.body.innerText.includes("O(E log V)");
      },
      { timeout: 25_000 },
    );
    const elapsed = Date.now() - t0;
    const done = await page.evaluate(() => {
      const d = document.querySelector(".quixi-reasoning");
      return {
        open: d?.hasAttribute("open") ?? false,
        summary: d?.querySelector("summary")?.textContent?.trim(),
        hasStep120: (d?.textContent ?? "").includes("Step 120"),
        hasCode: !!document.querySelector("pre code"),
        status: document.querySelector(".generation-status")?.textContent?.trim(),
      };
    });
    console.log(`[ux] Completed in ${elapsed}ms:`, done);
    await page.screenshot({ path: path.join(OUT_DIR, "mock-complete.png") });
    if (!done.hasStep120) throw new Error("Reasoning trace truncated before Step 120!");
    if (!done.hasCode) throw new Error("Final Rust code block missing!");
    if (done.summary !== "Reasoning") throw new Error(`Expected sealed summary "Reasoning", got ${done.summary}`);

    // 5. Inline prompt edit + Enter auto-regenerates
    const editBtn = page.getByRole("button", { name: /^Edit/i }).first();
    await editBtn.click({ force: true });
    const inlineEditor = page.locator(".message-edit-inline textarea").first();
    await inlineEditor.waitFor({ state: "visible", timeout: 5_000 });
    await inlineEditor.fill("implement dijkstra in rust");
    await inlineEditor.press("Enter");
    await page.waitForFunction(
      () => document.body.innerText.includes("Regenerated cleanly from inline prompt edit."),
      { timeout: 15_000 },
    );
    await page.screenshot({ path: path.join(OUT_DIR, "mock-edited.png") });
    console.log("[ux] Inline prompt edit + Enter regeneration passed.");

    if (errors.length > 0) {
      throw new Error(`Browser errors detected:\n${errors.join("\n")}`);
    }
    console.log(`[ux] Screenshots saved to ${OUT_DIR}`);
  } finally {
    await context.close();
    server.close();
  }
}

async function runLocalSuite(browser) {
  console.log(`\n=== QuixiChat Live Local Server Verification (${LOCAL_URL}) ===`);
  if (!(await isReachable(`${LOCAL_URL}/models`))) {
    throw new Error(`Local server is not reachable at ${LOCAL_URL}/models. Set LOCAL_URL=http://<host>:<port>/v1.`);
  }
  const localHost = new URL(LOCAL_URL).host;
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const page = await context.newPage();
  const errors = [];

  page.on("pageerror", (err) => errors.push(`[pageerror] ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.text().includes("[quixi:")) {
      console.log(`[browser:${msg.type()}] ${msg.text()}`);
    }
    if (msg.type() === "error") errors.push(`[console.error] ${msg.text()}`);
  });
  page.on("request", (req) => {
    if (req.url().includes("chat/completions") && req.method() === "POST") {
      console.log("[request] POST", req.url(), "body:", req.postData()?.slice(0, 400));
    }
  });
  page.on("response", (res) => {
    if (res.url().includes("chat/completions")) {
      console.log("[response]", res.status(), res.url());
    }
  });
  page.on("requestfailed", (req) => {
    if (req.url().includes(localHost)) {
      console.log("[requestfailed]", req.url(), req.failure()?.errorText);
    }
  });

  try {
    const composer = await connectLocalAndReload(page, LOCAL_URL);
    if (LOCAL_MODEL) {
      const sel = page.locator("select").first();
      const matchingValue = await sel.evaluate((s, target) => {
        const opt = Array.from(s.options).find((o) => o.text.includes(target) || o.value.includes(target));
        return opt?.value ?? null;
      }, LOCAL_MODEL);
      if (matchingValue) {
        await sel.selectOption(matchingValue);
        console.log(`[ux] Selected model matching "${LOCAL_MODEL}"`);
      }
    }

    await composer.fill(LOCAL_PROMPT);
    const t0 = Date.now();
    await composer.press("Enter");

    let expanded = false;
    let lastReasoning = -1;
    let lastAnswer = -1;
    let stalledTicks = 0;

    for (let tick = 0; tick < 120; tick++) {
      await page.waitForTimeout(2000);
      const state = await page.evaluate(() => {
        const status = document.querySelector(".generation-status")?.textContent?.trim() ?? "";
        const d = document.querySelector(".quixi-reasoning");
        const reasoningLen = d?.textContent?.length ?? 0;
        const summary = d?.querySelector("summary")?.textContent?.trim() ?? "";
        const open = d?.hasAttribute("open") ?? false;
        const parts = Array.from(document.querySelectorAll(".quixi-content-part")).map((el) => ({
          isReasoning: !!el.querySelector(".quixi-reasoning"),
          len: el.textContent?.length ?? 0,
        }));
        const answerLen = parts.filter((p) => !p.isReasoning).reduce((a, b) => a + b.len, 0);
        return { status, reasoningLen, summary, open, answerLen, partCount: parts.length };
      });
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`[t=${elapsed}s]`, JSON.stringify(state));

      if (!expanded && state.summary) {
        await page.locator(".quixi-reasoning summary").first().click().catch(() => {});
        expanded = true;
        console.log(`[t=${elapsed}s] Expanded Thinking…`);
      }

      if (!state.status.includes("Response in progress")) {
        await page.screenshot({ path: path.join(OUT_DIR, "ollama-complete.png") });
        if (state.status.includes("failed") || state.status.includes("stopped")) {
          throw new Error(`Live Ollama generation did not complete cleanly: ${state.status}`);
        }
        console.log(`[ux] Live Ollama completed in ${elapsed}s. Screenshot: ${path.join(OUT_DIR, "ollama-complete.png")}`);
        break;
      }

      if (state.reasoningLen > 0 && state.reasoningLen === lastReasoning && state.answerLen === lastAnswer) {
        stalledTicks++;
        if (stalledTicks >= 15) {
          await page.screenshot({ path: path.join(OUT_DIR, "ollama-stalled.png") });
          throw new Error(`Live Ollama stream stalled for 30s at t=${elapsed}s.`);
        }
      } else {
        stalledTicks = 0;
      }
      lastReasoning = state.reasoningLen;
      lastAnswer = state.answerLen;
    }

    if (errors.length > 0) {
      throw new Error(`Browser errors detected:\n${errors.join("\n")}`);
    }
  } finally {
    await context.close();
  }
}

const serverHandle = await ensureDevServer();
const browser = await chromium.launch({ headless: true });
try {
  if (MODE === "local") {
    await runLocalSuite(browser);
  } else {
    await runMockSuite(browser);
  }
  console.log("\nLIVE UX VERIFICATION PASSED!");
} finally {
  await browser.close();
  await serverHandle.close();
}
