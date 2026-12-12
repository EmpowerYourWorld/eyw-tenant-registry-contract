# Changelog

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
