# Changelog

## 0.3.0 (draft), 2026-12-16

**This version can break 0.2.0 data.** A solution with an `aiTier` now needs `aiAssessed` set as well (R16).

New:

- **Whether the AI risk was graded** on a Solution: `aiAssessed`, an optional field written by `risk-sizer`. True means AI, fully graded. False means AI, not graded. Empty means the risk check has not said the solution is AI. Rules:
  - R14: true needs an `aiTier`.
  - R15: false allows `aiTier` to be only empty or XL, where XL comes from the EU AI Act Annex III check.
  - R16: a set `aiTier` needs `aiAssessed` set.
  - R17: `aiCouncil` true with `aiAssessed` false needs an `aiTier` of XL.
- **`check.js` can check your own document:** `node check.js your-document.json`.
- **It can also check 0.2.0 documents.** For them, R16 is a warning, not a failure. A 0.2.0 document can't use `aiAssessed`.

Changed:

- **An empty `aiTier` no longer means "no AI, or not yet sized".** It can also mean the AI risk was not graded. To tell whether a solution in 0.3.0 data is AI, read `aiAssessed`: it is AI when that is set, true or false.

To move 0.2.0 data to 0.3.0:

1. Set `aiAssessed` to true on each solution whose AI risk was graded. Each of these needs an `aiTier`.
2. Set it to false on each AI solution whose AI risk was not graded. Its `aiTier` can only be empty or XL.
3. Change `contractVersion` to 0.3.0.

## 0.2.0 (draft), 2026-12-12

New, all optional:

- **Gate conditions.** A gate pass may carry `conditions`, each with `text`, `due` (`beforeBuild` or `beforeGoLive`) and `ownerRole`. Rule R11: only a gate pass carries them.
- **AI tier and AI Council route** on a Solution: `aiTier` (S to XL, or empty) and `aiCouncil` (true, false or empty), written by `risk-sizer`. `size` stays the effective size. Rule R13: `size` is never lower than `aiTier`.
- **Closing a duplicate or withdrawn idea.** Two new ways from `proposed` to `retired`, written by `assess`: a gate redirect that names the existing solution it duplicates, and a status accept when the owner withdraws the idea. Rule R12: a retired solution has a decision that allows it.

Changed:

- **R4** now accepts a redirect with no `waitingFor` when it names the solution it duplicates.
- `x-transitions` may now list the same status change more than once, once for each decision that allows it, but always with the same writer.

R12 is new: a document with a retired solution that has none of those decisions now fails `check.js`.

## 0.1.0 (draft), 2026-12-01

The first public draft. It covers five entities (Solution, Owner, Asset, Asset link and Decision), the solution statuses and the writer for each status change, and rules R1 to R10. It comes with a worked example and `check.js`.
