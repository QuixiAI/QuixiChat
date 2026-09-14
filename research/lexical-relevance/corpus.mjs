/** Plan 07 user relevance study, corpus: an authored, redistributable
 * (CC0) synthetic history shaped like one small real archive — imported
 * ChatGPT/Claude threads, native threads with fenced code, long assistant
 * answers with facts in the tail, near-duplicate clusters that share
 * vocabulary while only one thread carries the judged fact, and everyday
 * short threads as distractor mass. Every record is invented; no private
 * history and no third-party passages.
 *
 * Judgments are by construction: each query names the message keys that
 * carry the fact it asks for. Near-duplicate cluster members that share the
 * vocabulary but not the fact are explicitly judged nonrelevant by their
 * absence from `relevant`.
 *
 * Query categories reflect how people search their own history:
 * - phrase: the user quotes words they remember writing/reading.
 * - keywords: two or three distinctive co-located words, no quotes.
 * - question: a natural-language question; several deliberately contain
 *   words that appear nowhere in the target (the recorded all-term AND
 *   limitation of Exact/Best-lexical is a finding, not a surprise).
 * - title: words from the thread's title/topic.
 * - code: an identifier from inside a fenced code block.
 */

const longAnswer = (paragraphs, tailFact) => paragraphs.join("\n\n") + "\n\n" + tailFact;

export const threads = [
  // --- near-duplicate cluster: backup rotation (imported ChatGPT) ---
  {
    key: "backup-chatgpt",
    title: "Backups and rotation policy",
    tags: ["ops", "backups"],
    importSource: "chatgpt",
    messages: [
      { key: "m1", role: "user", text: "How should I rotate my backups? I have three external drives." },
      { key: "m2", role: "assistant", text: longAnswer([
        "A simple rotation that survives one dead drive: grandfather-father-son.",
        "Label the drives A, B and C. Every day you back up to the current father; on Friday the father is promoted to grandfather and the oldest grandfather becomes the new father.",
        "Keep the grandfather off-site in a locker at the office, and test a restore from it once a quarter. An untested backup is a hope, not a backup.",
      ], "The office locker combination is 4417 and the Friday promotion happens after 18:00, before the cleaning crew arrives.") },
    ],
  },
  {
    key: "backup-claude",
    title: "Backup schedule question",
    tags: ["ops", "backups"],
    importSource: "claude",
    messages: [
      { key: "m1", role: "user", text: "What backup rotation would you recommend for family photos?" },
      { key: "m2", role: "assistant", text: longAnswer([
        "For family photos I would keep the rotation simple: one drive at home, one at a relative's house, swapped monthly.",
        "Rotate on the first weekend of the month, verify the copy with a checksum tool, and keep at least two months of history so a silent corruption does not overwrite everything.",
      ], "Store the spare drive at my sister's place in Utrecht, on the bookshelf behind the desk.") },
    ],
  },
  {
    key: "backup-native",
    title: "Restarting the backup routine",
    tags: ["ops"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "I keep forgetting the backup rotation. Again." },
      { key: "m2", role: "assistant", text: "Set a recurring calendar event named backup rotation with an alert the evening before, and put the drives next to the front door so the rotation happens on your way out. Consistency beats cleverness for a three-drive rotation." },
    ],
  },

  // --- near-duplicate cluster: keychain / secret storage ---
  {
    key: "keychain-chatgpt",
    title: "Storing API keys safely",
    tags: ["security", "providers"],
    importSource: "chatgpt",
    messages: [
      { key: "m1", role: "user", text: "Where should I store provider API keys on my Mac?" },
      { key: "m2", role: "assistant", text: longAnswer([
        "Use the macOS keychain rather than a dotfile: it is encrypted at rest, locked by your login password, and every command-line tool can read it through the security utility.",
        "Create one generic password item per service, name it after the service, and never paste the key into a shell history — pass it through a prompt or a file you delete afterwards.",
      ], "The keychain item name I settled on is quixi-anthropic-key, created with security add-generic-password.") },
    ],
  },
  {
    key: "keychain-claude",
    title: "API key hygiene",
    tags: ["security", "providers"],
    importSource: "claude",
    messages: [
      { key: "m1", role: "user", text: "Is a dotfile ok for API keys? Asking for a friend." },
      { key: "m2", role: "assistant", text: "A dotfile is plaintext on disk: any process you run, any backup you make and any sync folder you share gets a copy. Prefer the keychain or an environment variable injected by your launcher, rotate keys that ever lived in a dotfile, and keep one key per service so rotation is cheap." },
    ],
  },
  {
    key: "keychain-native",
    title: "Rotating the provider key",
    tags: ["security"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "The old key leaked into a screenshot. Rotating now." },
      { key: "m2", role: "assistant", text: "Rotate in this order: create the new key at the provider, add it as a new keychain item, repoint the app, confirm one request works, then revoke the old key at the provider. Keep both names distinct so you can tell which is which in the keychain list." },
    ],
  },

  // --- near-duplicate cluster: garden irrigation ---
  {
    key: "garden-drip",
    title: "Drip irrigation timer settings",
    tags: ["garden"],
    importSource: "chatgpt",
    messages: [
      { key: "m1", role: "user", text: "How long should the drip irrigation run for raised beds?" },
      { key: "m2", role: "assistant", text: longAnswer([
        "For raised beds with drip line, run time matters less than weekly volume: aim for roughly 25 millimetres per week in summer, delivered in two or three sessions so the water soaks past the surface.",
        "With 2 litre-per-hour emitters that is about 45 minutes per session; sandy soil wants shorter, more frequent runs and clay wants the opposite.",
      ], "My timer ends up at 45 minutes on Tuesday, Thursday and Saturday, starting at 06:15 before the heat.") },
    ],
  },
  {
    key: "garden-soaker",
    title: "Soaker hose for the tomato bed",
    tags: ["garden"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "Is a soaker hose better than drip for tomatoes?" },
      { key: "m2", role: "assistant", text: "A soaker hose is fine for one tomato bed: it wets a wide strip, which tomatoes like once mulched. Drip wins when you have many separate beds or pots, because you can tune each line. Either way water the root zone, never the leaves, and mulch after watering to keep the moisture in." },
    ],
  },
  {
    key: "garden-greenhouse",
    title: "Greenhouse watering while on holiday",
    tags: ["garden", "travel"],
    importSource: "claude",
    messages: [
      { key: "m1", role: "user", text: "Two weeks away. How do I keep the greenhouse alive?" },
      { key: "m2", role: "assistant", text: "Capillary matting on a staging bench plus one large reservoir keeps pots alive for two weeks; shade paint on the south side cuts evaporation more than extra water does. Group the pots tightly so they humidify each other, and ask a neighbour to refill the reservoir once." },
    ],
  },

  // --- native coding threads ---
  {
    key: "code-sqlite",
    title: "SQLite WAL checkpoint tuning",
    tags: ["code", "storage"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "My WAL file keeps growing. What do I set?" },
      { key: "m2", role: "assistant", text: "Set a busy timeout, keep synchronous NORMAL in WAL mode, and schedule passive checkpoints yourself instead of waiting for the default thousand-page threshold:\n```sql\nPRAGMA journal_mode=WAL;\nPRAGMA synchronous=NORMAL;\nPRAGMA wal_autocheckpoint=0;\n-- then, between transactions:\nPRAGMA wal_checkpoint(PASSIVE);\n```\nThe wal_checkpoint_pragma_threshold constant in the pool code is the only place the thousand-page default is still referenced." },
    ],
  },
  {
    key: "code-rust",
    title: "Rust channel vs mutex for the relay",
    tags: ["code", "rust"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "Should the relay own state behind a mutex or receive messages over a channel?" },
      { key: "m2", role: "assistant", text: "Own the state behind one mutex and take messages over a channel; do not share the queue across await points. The pattern that survives:\n```rust\nlet relay = Arc::new(RelayState::default());\ntokio::spawn(async move {\n    while let Some(frame) = inbound_rx.recv().await {\n        let mut queues = relay.queues.lock().expect(\"queues poisoned\");\n        queues.admit_bounded(frame);\n    }\n});\n```\nThe relay_admit_bounded function is where every bound is enforced; nothing else admits frames." },
    ],
  },
  {
    key: "code-ts",
    title: "Typing the search page cursor",
    tags: ["code", "search"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "How do I type the opaque pagination cursor without lying about it?" },
      { key: "m2", role: "assistant", text: "Make the cursor an opaque branded string and decode it in exactly one place:\n```ts\nexport type SearchCursor = string & { readonly __cursor: unique symbol };\nexport function decodeCursor(raw: string | null): SearchOffset | null {\n  if (raw === null) return null;\n  const parsed = JSON.parse(Buffer.from(raw, \"base64url\").toString(\"utf8\"));\n  return validateSearchOffset(parsed);\n}\n```\nEvery consumer that needs the offset goes through decodeCursor; the brand stops anyone passing a user string straight back in." },
    ],
  },
  {
    key: "code-python",
    title: "Batching embeddings in Python",
    tags: ["code", "embedding"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "What batch size for the encoder at work?" },
      { key: "m2", role: "assistant", text: "For the CPU reference run, 16 fits comfortably and keeps the tails honest:\n```python\nEMBED_BATCH = 16\nfor start in range(0, len(chunks), EMBED_BATCH):\n    batch = chunks[start:start + EMBED_BATCH]\n    vectors = encode(batch)\n    writer.write_partial(start, vectors)\n```\nThe writer.write_partial call is the resumable seam — everything before it can crash and rerun." },
    ],
  },
  {
    key: "code-bash",
    title: "Release checklist script",
    tags: ["code", "release"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "Give me the preflight one-liner for the release." },
      { key: "m2", role: "assistant", text: "Fail fast, in order, with the reason on stdout:\n```bash\nset -euo pipefail\nverify_bundle_sha256() { sha256sum --check release-manifest.txt; }\nverify_bundle_sha256 && codesign --verify --strict release/QuixiChat.app\n```\nThe verify_bundle_sha256 helper is referenced twice in the checklist so nobody skips it." },
    ],
  },
  {
    key: "code-json",
    title: "Manifest schema for the model pins",
    tags: ["code", "embedding"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "What does the pin manifest look like?" },
      { key: "m2", role: "assistant", text: "One entry per artifact, size plus digest, nothing else:\n```json\n{\n  \"artifacts\": {\n    \"arctic-xs.qxmodel\": { \"byteLength\": 95556, \"sha256\": \"d15cd90acf9df739\" }\n  }\n}\n```\nNote the sha256 is the artifact digest, not a git object id; the loader compares both fields before trusting a cache hit." },
    ],
  },

  // --- long-answer threads with tail facts ---
  {
    key: "long-permits",
    title: "Kitchen extension permit diary",
    tags: ["house"],
    importSource: "chatgpt",
    messages: [
      { key: "m1", role: "user", text: "Write down everything we learned about the permit process." },
      { key: "m2", role: "assistant", text: longAnswer([
        "The council splits the work into two applications: the structural change and the drainage connection. Only the drainage one has a statutory deadline.",
        "The structural application needs drawings at 1:50, a site plan, and a calculation sheet from the engineer; the drainage application needs none of those, only a location plan and the fee.",
        "Fees: structural 480, drainage 210, inspection visits 95 each. The inspector visits twice by default; a third visit is charged and usually unnecessary if the first two go well.",
        "Timeline from the neighbours' experience: six weeks for structural acknowledgement, another four for the drainage consent, and the build itself can legally start only after both are in hand.",
        "What actually delayed us: the engineer's calculation sheet used the wrong snow-load zone, and the resubmission cost two weeks. The zone for our postcode is 2b, not 2a.",
        "The neighbour objection window is 21 days from the site notice, and the notice must be physical paper on the fence, not just the online filing.",
      ].concat(Array.from({ length: 40 }, (_, index) => `Diary note ${index + 1}: the usual weekly summary of small site progress, material deliveries, weather delays and phone calls with the contractor, none of which changes the facts above.`)), "The final inspection is booked for the 14th of November at 09:30 and the inspector's name is Mrs Adeyemi.") },
    ],
  },
  {
    key: "long-train",
    title: "Night train booking research",
    tags: ["travel"],
    importSource: "claude",
    messages: [
      { key: "m1", role: "user", text: "Everything about the night train options to the Alps, please." },
      { key: "m2", role: "assistant", text: longAnswer([
        "Three realistic options: the direct sleeper, the couchette with one change, and the day train with a hotel at the far end.",
        "The direct sleeper leaves at 22:16 and arrives 08:40; the couchette connection leaves 20:05, changes at 02:50, and arrives 09:55. The day train leaves 07:02 and arrives 16:10.",
        "Prices in February: sleeper 129 solo, 89 shared; couchette 74; day train 49 plus a hotel from 60. Booking opens six months ahead for the sleeper and three months for the couchette.",
        "Bicycle rules: the sleeper takes two bikes per departure, the couchette takes none, the day train takes four with a reservation.",
      ].concat(Array.from({ length: 30 }, (_, index) => `Research note ${index + 1}: a paragraph comparing secondary details — seat orientations, catering, luggage racks, plug availability, quiet coaches and refund conditions — deliberately repetitive filler between the facts that matter.`)), "The couchette change at 02:50 is at Innsbruck and platform 7 is the one that always has the lift working.") },
    ],
  },
  {
    key: "long-insurance",
    title: "Home insurance renewal notes",
    tags: ["house", "money"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "Summarise the renewal calls before I forget." },
      { key: "m2", role: "assistant", text: longAnswer([
        "Three quotes: current insurer 412, the mutual 378, the online-only 349. All three include the bicycle cover; only the mutual includes the home office equipment without a rider.",
        "The excess differs: 150 current, 250 mutual, 500 online-only. At a 250 excess the online-only price is only better if you never claim.",
        "The mutual requires an alarm service connected to a station; the other two do not. The station fee is 18 per month, which erases the price difference in eleven months.",
      ].concat(Array.from({ length: 25 }, (_, index) => `Call note ${index + 1}: routine call-centre transcript summary with hold times, reference numbers and scripted refusals, none of which change the comparison.`)), "The mutual's reference number for the alarm rider is HOM-88231 and the deadline to accept the quote is the 30th.") },
    ],
  },
  {
    key: "long-sourdough",
    title: "Sourdough troubleshooting log",
    tags: ["baking"],
    importSource: null,
    messages: [
      { key: "m1", role: "user", text: "The crumb is gummy again. Full log of what we tried." },
      { key: "m2", role: "assistant", text: longAnswer([
        "Gummy crumb has three usual causes here: underbaked core, over-hydrated dough, or a slice cut before cooling. We have proven all three apply at different times.",
        "The fix that held: 78% hydration instead of 82%, core temperature 97 degrees measured with a probe, and a full two-hour cool before the first cut.",
        "Oven config that held: stone preheated 45 minutes at 250, steam for the first 15 minutes, then 225 fan for 22 more.",
      ].concat(Array.from({ length: 35 }, (_, index) => `Bake log ${index + 1}: flour brand, room temperature, starter activity, timings and crumb photos described in words, one more iteration of the same experiment.`)), "The probe that finally reads true is the yellow one, and the correct core temperature is 97 degrees, not the 93 the red probe shows.") },
    ],
  },

  // --- everyday distractor threads ---
  { key: "chat-dentist", title: "Dentist appointment", tags: ["health"], importSource: null, messages: [
    { key: "m1", role: "user", text: "When was the last checkup? I need to book." },
    { key: "m2", role: "assistant", text: "The last checkup was in March; the clinic sends a reminder six weeks ahead, and morning slots on Tuesdays are the ones that are never overbooked." },
  ] },
  { key: "chat-bike", title: "Bike service quotes", tags: ["bike"], importSource: null, messages: [
    { key: "m1", role: "user", text: "What did the two shops quote for the service?" },
    { key: "m2", role: "assistant", text: "The first shop quoted 89 for the full service plus 24 for the brake pads; the second quoted 105 all-in but includes a free winter check." },
  ] },
  { key: "chat-movie", title: "Film night shortlist", tags: ["family"], importSource: null, messages: [
    { key: "m1", role: "user", text: "Shortlist for Friday film night?" },
    { key: "m2", role: "assistant", text: "Shortlist: the one with the lighthouse keeper, the heist comedy everyone slept through last time, and the new animation the kids already saw twice." },
  ] },
  { key: "chat-plumber", title: "Plumber and the boiler noise", tags: ["house"], importSource: null, messages: [
    { key: "m1", role: "user", text: "The boiler knocks again. What did he say last time?" },
    { key: "m2", role: "assistant", text: "He said the knock is air in the loop, bleeding the upstairs radiator fixes it for a season, and if it returns within a month the expansion vessel needs repressurising." },
  ] },
  { key: "chat-lamp", title: "Where did we buy the lamp", tags: ["house"], importSource: null, messages: [
    { key: "m1", role: "user", text: "The living room lamp — which shop was it?" },
    { key: "m2", role: "assistant", text: "The floor lamp was from the second-hand shop on the corner of the market square, the one that is closed on Mondays; the shade came from the big-box store later." },
  ] },
  { key: "chat-password", title: "Router admin password change", tags: ["network"], importSource: null, messages: [
    { key: "m1", role: "user", text: "Did we ever change the router admin password?" },
    { key: "m2", role: "assistant", text: "Yes — it is written on the card in the kitchen drawer, changed after the guest network was added, and the guest network has its own separate passphrase." },
  ] },
  { key: "chat-present", title: "Present for Dad", tags: ["family"], importSource: null, messages: [
    { key: "m1", role: "user", text: "Ideas for Dad's birthday?" },
    { key: "m2", role: "assistant", text: "Shortlist from earlier: the pruning saw he admired at the garden centre, a year of the astronomy magazine, or the good headphones he would never buy himself." },
  ] },
  { key: "chat-choir", title: "Choir concert dates", tags: ["music"], importSource: null, messages: [
    { key: "m1", role: "user", text: "When are the choir concerts this season?" },
    { key: "m2", role: "assistant", text: "Two concerts: the winter one on the second Sunday of December, and the spring one the last weekend of April; the dress rehearsal is always the Thursday before." },
  ] },

  // --- topical imported threads (single, not clusters) ---
  {
    key: "import-opfs",
    title: "OPFS vs IndexedDB for the archive",
    tags: ["storage", "code"],
    importSource: "chatgpt",
    messages: [
      { key: "m1", role: "user", text: "Which should hold the archive database, OPFS or IndexedDB?" },
      { key: "m2", role: "assistant", text: longAnswer([
        "OPFS with a real SQLite WASM gives you a file, which means the exact database engine you test is the one in production, plus byte-level export of the container.",
        "IndexedDB gives you records, not files: transactions over object stores, structured clone, and no way to hand the bytes to a native host unmodified.",
        "For an archive you want to export and restore verbatim, the file semantics win: the access handle API streams bounded reads and writes, and the sync access handles in workers keep the index maintenance off the main thread.",
      ], "The decision recorded at the time: OPFS with the sync access handle in a dedicated worker, IndexedDB only for the session cache.") },
    ],
  },
  {
    key: "import-switch",
    title: "Switching providers mid-conversation",
    tags: ["providers"],
    importSource: "claude",
    messages: [
      { key: "m1", role: "user", text: "What happens to an old conversation when I switch the provider?" },
      { key: "m2", role: "assistant", text: longAnswer([
        "The history stays byte-identical; the switch is recorded as an event on the conversation, and the next attempt carries the new provider and model on a fresh branch.",
        "What changes is the request mapping: token limits, image handling and tool syntax differ per provider, so a compatibility report is computed before the first attempt on the new route.",
      ], "The rule of thumb we wrote down: switching is a new branch on the same conversation, never a rewrite of the old records.") },
    ],
  },
  {
    key: "import-pdf",
    title: "Long PDF extraction notes",
    tags: ["documents"],
    importSource: "chatgpt",
    messages: [
      { key: "m1", role: "user", text: "Notes on extracting text from that 400-page PDF?" },
      { key: "m2", role: "assistant", text: longAnswer([
        "Native text extracts page by page with positions intact; the danger zone is scanned pages mixed into a native document, which arrive as images with no text layer.",
        "The pipeline detects low-text pages explicitly and refuses them with a reason instead of silently indexing empty strings, and lexical indexing never waits for the slower passes.",
      ], "The 400-page committee document extracted in 41 seconds and only pages 212 to 218 were scanned images.") },
    ],
  },
];

/** Import sources shared by the imported threads. */
export const importSources = [
  { key: "chatgpt", provider: "openai", method: "extension", importerName: "chatgpt-web", importerVersion: "1" },
  { key: "claude", provider: "anthropic", method: "fixture", importerName: "claude-export", importerVersion: "1" },
];

/**
 * Queries. `relevant` lists message keys judged relevant by construction;
 * every other message (including near-duplicate cluster members that share
 * the vocabulary) is nonrelevant in this closed corpus.
 */
export const queries = [
  // phrase — quoted words the user remembers
  { key: "p01", category: "phrase", query: '"office locker combination"', relevant: ["backup-chatgpt/m2"], note: "tail fact of the long imported answer" },
  { key: "p02", category: "phrase", query: '"bookshelf behind the desk"', relevant: ["backup-claude/m2"], note: "near-duplicate cluster, fact only in the Claude import" },
  { key: "p03", category: "phrase", query: '"quixi-anthropic-key"', relevant: ["keychain-chatgpt/m2"], note: "keychain item name" },
  { key: "p04", category: "phrase", query: '"starting at 06:15"', relevant: ["garden-drip/m2"], note: "timer setting in the tail" },
  { key: "p05", category: "phrase", query: '"the zone for our postcode is 2b"', relevant: ["long-permits/m2"], note: "fact buried under 40 diary-note paragraphs" },
  { key: "p06", category: "phrase", query: '"platform 7 is the one that always has the lift working"', relevant: ["long-train/m2"], note: "fact buried under 30 research notes" },
  { key: "p07", category: "phrase", query: '"HOM-88231"', relevant: ["long-insurance/m2"], note: "reference number in the tail" },
  { key: "p08", category: "phrase", query: '"the yellow one"', relevant: ["long-sourdough/m2"], note: "probe colour, tail fact" },
  { key: "p09", category: "phrase", query: '"wal_autocheckpoint=0"', relevant: ["code-sqlite/m2"], note: "pragma inside a fenced SQL block" },
  { key: "p10", category: "phrase", query: '"relays the owned state"', relevant: [], note: "negative control: these words appear nowhere in the corpus" },
  { key: "p11", category: "phrase", query: '"second-hand shop on the corner of the market square"', relevant: ["chat-lamp/m2"], note: "everyday short thread" },
  { key: "p12", category: "phrase", query: '"sync access handle in a dedicated worker"', relevant: ["import-opfs/m2"], note: "decision sentence in the tail" },

  // keywords — distinctive co-located words, unquoted
  { key: "k01", category: "keywords", query: "grandfather father son rotation", relevant: ["backup-chatgpt/m2"], note: "scheme name words; cluster siblings lack them" },
  { key: "k02", category: "keywords", query: "capillary matting reservoir greenhouse", relevant: ["garden-greenhouse/m2"], note: "holiday watering cluster sibling" },
  { key: "k03", category: "keywords", query: "snow-load zone resubmission", relevant: ["long-permits/m2"], note: "permit delay detail" },
  { key: "k04", category: "keywords", query: "couchette Innsbruck change", relevant: ["long-train/m2"], note: "night train connection" },
  { key: "k05", category: "keywords", query: "expansion vessel repressurising bleeding", relevant: ["chat-plumber/m2"], note: "everyday boiler advice" },
  { key: "k06", category: "keywords", query: "branded string decode cursor", relevant: ["code-ts/m2"], note: "cursor typing discussion" },
  { key: "k07", category: "keywords", query: "busy timeout passive checkpoints", relevant: ["code-sqlite/m2"], note: "WAL tuning" },
  { key: "k08", category: "keywords", query: "scanned pages text layer refuses", relevant: ["import-pdf/m2"], note: "PDF extraction guard" },
  { key: "k09", category: "keywords", query: "excess mutual alarm station", relevant: ["long-insurance/m2"], note: "insurance comparison" },
  { key: "k10", category: "keywords", query: "hydration core temperature probe", relevant: ["long-sourdough/m2"], note: "sourdough fix" },
  { key: "k11", category: "keywords", query: "bicycle couchette reservation", relevant: ["long-train/m2"], note: "bike rules paragraph" },
  { key: "k12", category: "keywords", query: "dotfile plaintext rotate keychain", relevant: ["keychain-claude/m2"], note: "key hygiene answer" },

  // question — natural language; several include words absent from targets
  { key: "q01", category: "question", query: "how long should I run the drip irrigation?", relevant: ["garden-drip"], note: "words mostly present (run, drip, irrigation)" },
  { key: "q02", category: "question", query: "where do I keep the spare backup drive?", relevant: ["backup-claude"], note: "'spare' and 'keep' absent from target" },
  { key: "q03", category: "question", query: "what is the keychain item called?", relevant: ["keychain-chatgpt"], note: "'called' present, matches" },
  { key: "q04", category: "question", query: "when is the final kitchen inspection?", relevant: ["long-permits"], note: "'kitchen' absent from target message (title has it)" },
  { key: "q05", category: "question", query: "which train has bike spaces?", relevant: ["long-train"], note: "'spaces' absent (target says takes two bikes)" },
  { key: "q06", category: "question", query: "what baking temperature for the sourdough loaves?", relevant: ["long-sourdough"], note: "'loaves' absent; temperatures present" },
  { key: "q07", category: "question", query: "how do I stop the boiler knocking?", relevant: ["chat-plumber"], note: "'knocking' vs 'knock' — stem matters" },
  { key: "q08", category: "question", query: "what did the second shop quote for brakes?", relevant: ["chat-bike"], note: "'brakes' vs 'brake pads'" },
  { key: "q09", category: "question", query: "can the couchette carry a bicycle?", relevant: ["long-train"], note: "'carry' absent (target says takes none)" },
  { key: "q10", category: "question", query: "who is the inspector for the visit?", relevant: ["long-permits"], note: "'who'/'visit' partially present; name is in the tail" },
  { key: "q11", category: "question", query: "which probe reads the true core temperature?", relevant: ["long-sourdough"], note: "all content words present" },
  { key: "q12", category: "question", query: "how do I watermark my exported photos?", relevant: [], note: "negative control: nothing in the corpus answers this" },

  // title — words from the thread title/topic
  { key: "t01", category: "title", query: "backup rotation policy", relevant: ["backup-chatgpt"], note: "title of the cluster member with the facts" },
  { key: "t02", category: "title", query: "storing API keys safely", relevant: ["keychain-chatgpt"], note: "keychain thread title" },
  { key: "t03", category: "title", query: "night train booking research", relevant: ["long-train"], note: "long thread title" },
  { key: "t04", category: "title", query: "sourdough troubleshooting log", relevant: ["long-sourdough"], note: "long thread title" },
  { key: "t05", category: "title", query: "wal checkpoint tuning", relevant: ["code-sqlite"], note: "code thread title" },
  { key: "t06", category: "title", query: "permit diary kitchen extension", relevant: ["long-permits"], note: "words inverted from the title" },
  { key: "t07", category: "title", query: "router admin password", relevant: ["chat-password"], note: "everyday thread title" },
  { key: "t08", category: "title", query: "opfs versus indexeddb", relevant: ["import-opfs"], note: "storage thread title, versus spelled out" },

  // code — identifiers from inside fenced blocks
  { key: "c01", category: "code", query: "wal_checkpoint_PASSIVE", relevant: ["code-sqlite/m2"], note: "SQL pragma call" },
  { key: "c02", category: "code", query: "decodeCursor", relevant: ["code-ts/m2"], note: "TypeScript function name" },
  { key: "c03", category: "code", query: "EMBED_BATCH", relevant: ["code-python/m2"], note: "Python constant" },
  { key: "c04", category: "code", query: "verify_bundle_sha256", relevant: ["code-bash/m2"], note: "bash helper function" },
];
