# The Ideal QuixiChat Experience
*A product narrative for sovereign, multi-provider AI chat.*

---

## Part 1: First Launch & Onboarding (Minutes 0–3)

### Minute 0: The First Screen — "Bring Your Accounts Home"
The user opens QuixiChat for the first time. There is no wall of legalese, no settings labyrinth, and no empty grey void. The screen is calm, warm dark charcoal, centered, with a single clear promise:

> **Your AI conversations, all in one place — owned by you.**
> Connect an account to start chatting and bring your history with you.

Directly below sits a clean, tactile row of provider cards: **OpenAI (ChatGPT)**, **Anthropic (Claude)**, **xAI (Grok)**, **Google (Gemini)**, and a quiet **Local / Custom server** pill underneath for power users running Ollama, vLLM, or LM Studio.

There is no "Create a Quixi account" screen. No email verification. Everything starts on their device.

### Minute 1: Effortless Connection
The user clicks **Claude** (or **ChatGPT**). A focused sheet slides smoothly into view with two clear paths:
1. **Connect to chat** — Paste an API key or sign in with OAuth. As soon as they paste a key, Quixi validates it live in ~300 ms, shows a subtle green check (`Connected · 6 models ready`), and asks a single, human question: *"Keep keys encrypted on this device?"* (one passphrase or OS Keychain/Touch ID on desktop — never a forced blocker).
2. **Bring your history** — Right inside the same flow, Quixi offers the fastest way to pull in their past chats from that provider:
   - *Live sync via browser link/extension* ("Connect your logged-in ChatGPT/Claude/Gemini/Grok tab — we'll pull your chats directly onto your device"), **or**
   - *Drop your export ZIP* (with a 1-line link straight to that provider's export page).

The user connects **Claude** and **ChatGPT**, drops their ChatGPT export ZIP (or kicks off the browser sync), and clicks **Start chatting**. They don't have to wait for the import to finish.

### Minute 2: The "Aha" Moment
They land in the main chat workspace.
- In the left sidebar, their conversations are already streaming in — grouped naturally (`Today`, `Yesterday`, `Previous 7 days`, `Earlier`), each carrying a tiny, tasteful provider icon showing where it started (ChatGPT, Claude, Grok, Gemini).
- A quiet, non-blocking pill in the bottom corner of the sidebar shows: *`Importing & indexing 412 chats… (68%)`*. They can immediately click any imported chat, read it, search it, or start a new one while the rest finishes locally in the background.
- Within two minutes, years of scattered thinking across four different walled gardens are unified into one fast, local, searchable mind.

---

## Part 2: Daily Use

### 1. Opening Quixi Every Morning
Quixi opens instantly to where they left off — or to a clean, centered **"What are we working on?"** empty state with the cursor already blinking in the floating pill composer. No "reconnect" prompts, no expired sessions, no clutter.

- **`Enter` sends**, **`Shift+Enter` adds a newline**, draft clears immediately, and the response starts streaming in milliseconds.
- **`Cmd+K`** (or clicking **Search** in the sidebar) opens a lightning-fast Spotlight-style command & search palette that searches across *every* conversation from *every* provider simultaneously — both exact keyword matches and meaning-based matches (*"that thread where we debated Postgres vs SQLite for the sync engine"*). Clicking a result jumps directly to that exact message, highlighted in context.

### 2. Switching Models Mid-Conversation (Zero Friction)
This is where Quixi stops feeling like a wrapper and starts feeling like a superpower.

Suppose the user opens a 20-turn architecture conversation they originally started in **Claude** last month. Now they want **GPT** to critique it, or **Gemini** to analyze a huge PDF they just dropped in, or their local **Qwen** model to draft the Rust implementation privately.

- Right inside the bottom-right of the composer sits a single, compact **Model pill** (`Claude Sonnet 4.6 ▾`).
- They click it (or press `Cmd+/`), type `gpt` or `grok` or `qwen`, and press `Enter`.
- Quixi seamlessly switches the active model for the next turn — no "export/copy-paste into another tab", no scary warning modals. If a prior attachment or reasoning block needs a minor adaptation for the new provider (e.g., an audio clip on a text-only model), a calm, one-line inline note appears right above the composer explaining what will be adapted, with zero jargon.
- They type *"Poke holes in this design"* and hit `Enter`.
- The new reply streams right underneath Claude's previous message, labeled subtly with OpenAI's icon and model name. The thread is now a living, multi-model conversation — owned by the user, not tied to any single vendor.

### 3. Cross-Conversation Memory (Personal RAG)
Inside the composer toolbar sits a simple, tactile pill: **Memory** (with a subtle brain/sparkle icon).
- **Off** — Pure conversation context only.
- **Auto (All chats)** — Quixi's local semantic index quietly searches across *all* of the user's history — ChatGPT, Claude, Grok, Gemini, and local chats alike — for the most relevant past chunks related to what they just asked, and injects them into the prompt automatically.
- **Scoped** — Optional quick filter to recall only from a specific tag, project, or provider.

**How it feels in practice:**
The user asks Gemini: *"Draft an email to Alex following up on our pricing model."*
1. Before the answer streams, a sleek, quiet status line appears: *`Recalling context from 3 past chats…`*
2. Once the reply begins, a compact, collapsible pill sits right above the response: **`Used 3 memories ▾`** (e.g., *Pricing brainstorm · Claude · 2 weeks ago*, *Alex intro notes · ChatGPT · Oct 14*, *Enterprise tiers · Grok · Nov 2*).
3. Clicking the pill lets the user inspect the exact snippets that were passed in, jump straight to any source conversation, or click `×` on an irrelevant snippet and hit **Regenerate** — total transparency, zero "creepy black-box memory" like the big labs.
4. Because the memory lives in *their* local database, switching from Claude to ChatGPT or a local model tomorrow doesn't erase a single memory. Their knowledge compounds forever across every model they will ever use.

### 4. Reading, Thinking, Editing & Comparing
- **Live Reasoning Traces:** When a reasoning model thinks, a clean **`Thinking… ›`** line appears. Clicking it mid-stream smoothly expands the live thought stream and keeps it open as tokens arrive; when the answer starts, it settles into a tidy collapsible **`Reasoning`** header above crisp Markdown and syntax-highlighted code blocks with 1-click **Copy code**.
- **Inline Editing & Branching:** Hovering over any previous prompt reveals a minimal icon bar (`Edit`, `Copy`, `Quote`). Clicking **Edit** turns that bubble into an inline editor; pressing `Enter` immediately branches and regenerates from that point, with a subtle `< 1 / 2 >` switcher so nothing is ever lost.
- **Second Opinion (Compare):** One click on **Compare** lets the user send the same prompt to 2–4 models side-by-side (e.g., Claude vs. GPT vs. Grok vs. local Qwen), pick the winner, and continue the thread from that answer seamlessly.
- **Attachments:** Dragging a PDF, screenshot, code file, or audio note anywhere onto the window attaches it as a clean pill in the composer, extracts its text locally so it becomes searchable forever, and sends it to any model that supports it.

### 5. Quiet Sovereignty (Ownership Without Homework)
The user never has to be a database administrator to own their data:
- **Always local, always fast:** Reading old chats, searching 5,000 conversations, and browsing attachments work instantaneously — even on an airplane with no Wi-Fi.
- **Effortless portability:** In **Export**, one click produces either a complete restorable Quixi backup or clean, human-readable Markdown folders they can open in Obsidian, VS Code, or grep from the terminal.
- **Zero lock-in:** If OpenAI raises prices, Anthropic degrades a model, or a new open-weight local model drops next Tuesday, the user swaps the model pill in two seconds — keeping 100% of their history, 100% of their cross-chat RAG memory, and 100% of their workflow intact.

---

### The Core Feeling
Using QuixiChat should feel like **Apple Notes meets Raycast meets Claude**: calm, instantaneous, keyboard-native, and quietly powerful — where the big AI labs are reduced to interchangeable intelligence engines plugged into *your* permanent, local memory.
