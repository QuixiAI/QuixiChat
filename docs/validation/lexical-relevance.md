# Lexical search: user relevance study

Date: 2026-09-14. Plan: [07](../plans/07_build_shared_chunks_and_fts.md) (the
open relevance measurement on its "large-archive latency, disk amplification
and relevance" line; latency and disk amplification are recorded in
[search-scale.md](search-scale.md) and [archive-scale.md](archive-scale.md)).

## Question this study answers

The shipped rank fixtures prove correctness (truncation, source mapping,
filters); they do not say whether a person searching their own history finds
what they judged relevant. This study runs user-shaped queries — quoted
phrases, keyword subsets, natural-language questions, title words and pasted
code identifiers — against the production lexical ranking and measures where
the judged target lands.

## Method

- Corpus ([corpus.mjs](../../research/lexical-relevance/corpus.mjs), CC0,
  hash recorded in the report): 30 threads / 60 messages / 65 indexed chunks —
  imported ChatGPT/Claude-style threads, native threads with fenced code,
  long assistant answers whose fact sits under 25–40 filler paragraphs,
  three near-duplicate clusters whose members share vocabulary while only one
  carries the judged fact, and everyday short threads as distractor mass.
- Runner ([run.mjs](../../research/lexical-relevance/run.mjs)): commits the
  corpus through the production `CanonicalRepository`, drains the production
  `SearchRepository` indexer over the hash-verified pinned SQLite WASM (the
  engine the storage worker ships — ranking is host-independent), then runs
  every query through the product `search` operation in Exact and Best (no
  semantic runtime enrolled, so Best reports `best_lexical`).
- Judgments are by construction. Phrase/keyword/code queries are judged at
  message level (the fact-carrying message); question/title queries at thread
  level (any hit in the judged thread counts). Chunk hits collapse to their
  message, title hits to their thread, first rank wins. Recall@k and MRR use
  the perf/retrieval definitions, macro-averaged per category; the two
  negative-control queries (no relevant material) are excluded from means and
  asserted to retrieve nothing.
- 48 queries: 12 phrase (one a negative control), 12 keywords, 12 questions
  (one a negative control), 8 title, 4 code identifiers.

```sh
node --experimental-transform-types research/lexical-relevance/run.mjs
```

Retained record: [lexical-relevance.json](results/lexical-relevance.json)
(corpus and query hashes, per-query rows, environment, checks). Environment:
Node v22.23.1, macOS 26.6.2, arm64, run 2026-09-14.

## Result (Exact; Best-lexical is identical at this corpus — same ranking, no semantic runtime)

| Category (queries) | Recall@1 | Recall@5 | Recall@10 | MRR |
| --- | --- | --- | --- | --- |
| phrase (11) | 1.000 | 1.000 | 1.000 | 1.000 |
| keywords (12) | 1.000 | 1.000 | 1.000 | 1.000 |
| question (11) | 0.000 | 0.000 | 0.000 | 0.000 |
| title (8) | 0.875 | 0.875 | 0.875 | 0.875 |
| code (4) | 0.750 | 0.750 | 0.750 | 0.750 |

## Findings

1. **Quoting what you wrote always finds it.** Every positive quoted-phrase
   query retrieved its judged message at rank 1, including facts buried under
   forty filler paragraphs and a tail fact behind a 4096-character chunk
   boundary. Keyword subsets (2–4 distinctive co-located words) also all hit
   rank 1, and the near-duplicate clusters never displaced the fact-carrying
   thread from the top five.
2. **Natural-language questions effectively cannot use Exact or Best-lexical.**
   All eleven scored questions retrieved nothing. Two mechanisms compound:
   the production query builder ANDs *every* term including stop-words
   ([ADR 0037](../decisions/0037-best-mode-lexical-matching.md)), so one
   absent word ("which", "versus", "spaces") empties the result; and every
   term must co-occur in a *single chunk*, so a question whose words span the
   user turn and the answer fails even when the thread plainly answers it.
   Even `which probe reads the true core temperature?` — all content words
   present in the target chunk — fails on "which". The product's intended
   answer is semantic Best (plan 21); for lexical use, users must quote
   distinctive words or search keywords. This is a recorded characteristic
   with quantified user cost, not a regression: the all-term choice was
   benchmarked in ADR 0037 and changing it needs its own benchmark slice.
3. **No stemming or synonymy.** `opfs versus indexeddb` finds nothing because
   the title says "OPFS vs IndexedDB"; "backups" does not match "backup",
   "knocking" does not match "knock". Users must repeat the authored form
   (title queries hit 7 of 8; the miss is exactly this).
4. **Pasted code identifiers match as tokenized, not as pasted.** `_` is an
   FTS token character (`tokenchars '_'`, schema.ts), so
   `verify_bundle_sha256` and `EMBED_BATCH` match their tokens and hit rank 1,
   but `wal_checkpoint_PASSIVE` finds nothing because the indexed code is
   `wal_checkpoint(PASSIVE)` — the parentheses split the token the query does
   not split. Pasting a component of an identifier works; pasting across
   punctuation does not.

## Regression invariants asserted by the runner

- the indexer reaches `ready` with zero pending sources over the whole corpus;
- every positive quoted-phrase and keyword query retrieves its judged target
  within the top five in Exact;
- both negative-control queries retrieve nothing in Exact and Best;
- Best without a semantic runtime reports `best_lexical`.

## Limits

Authored synthetic corpus the size of one small archive (65 chunks) with
constructed judgments; a user's real archive and real query distribution will
differ, and per-query behavior at 100k-message scale (latency, paging) is
[search-scale.md](search-scale.md), not this study. Ranking runs on the same
pinned SQLite WASM every host ships, so the numbers are host-independent;
per-host release measurements remain plan 24's host gates (installed Safari,
Windows, Linux — see HUMAN_DO.md). English-only, no morphology.
