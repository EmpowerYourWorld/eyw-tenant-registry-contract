# EYW tenant registry contract

The public contract for the EYW tenant registry: a JSON Schema for a shared record of the business solutions in a Microsoft 365 and Power Platform tenant. It covers who owns each solution, the assets each one runs on, and the decisions people made about them.

**Version 0.3.0, draft.** The shape can still change between minor versions until 1.0.0. Pin to a tag, not to `main`.

## Why it exists

Several tools need the same few facts about a tenant: which solutions exist, who is accountable for each one, and which apps, flows, agents and platforms each one uses. If every tool keeps its own copy, the copies drift. The tenant registry holds those facts once. Every tool reads it, and **each fact has exactly one writer**.

This repo holds only the contract: the entities, IDs, statuses, and who writes what. It says nothing about where a registry is hosted or how it is built. A tool that follows the contract can work with any registry that follows it too.

[Change Radar](https://github.com/SimonOwenDigital/change-radar) is the first tool to use it. It publishes the assets it discovers and reads solutions and owners back. Change Radar works without a registry; the contract applies only when one is present.

## Files

| File | What it is |
|---|---|
| [tenant-registry.schema.json](tenant-registry.schema.json) | The contract as JSON Schema (2020-12). `x-writer` on each field names its one writer, and `x-transitions` lists the status changes with the writer for each. |
| [examples/valid/](examples/valid/) | A worked example. All the data in it is made up. |
| [check.js](check.js) | Checks the schema, the examples, 39 broken copies that must fail, and a copy in the previous version that must pass with warnings. |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version. |

## Validate a document

You need Node.js 18 or later. There are no dependencies.

```
node check.js your-document.json
```

This checks your document against the schema and the rules below. It lists what failed, and any warnings. A warning never makes a document fail.

With no file, `node check.js` checks the schema's own consistency, the examples and the broken copies. The validator in `check.js` handles only the JSON Schema keywords this schema uses. Any standard 2020-12 validator, such as Ajv, can also validate a document against the schema. The rules in [Rules the schema can't express](#rules-the-schema-cant-express) need `check.js` or your own equivalent.

## Entities

| Entity | What it is | Writer |
|---|---|---|
| **Solution** | A business solution: something a person owns, funds and is accountable for. It is not a Power Platform solution. It enters as `proposed` when the idea is put forward and keeps the same ID until it is retired. | `assess` writes name, purpose, route and data set. `risk-sizer` writes size, whether the AI risk was graded, AI tier, the AI Council route and review state. Status follows the transition table. |
| **Owner** | Who is accountable for a solution. A solution has exactly one current `owner` record. When the owner changes, the old record is closed with `validTo`; records are never deleted. | `assess` |
| **Asset** | A deployed thing: app, flow, agent, prompt, COTS platform or code service. It is either `discovered` by a collector or `entered` by hand. | The collector or process that recorded it (`recorder`) |
| **Asset link** | Asset in solution, many to many. | The `proposer` creates it as `proposed`. The `solution-owner` confirms or rejects it; an administrator acts in this role for disputes and for solutions with no owner. |
| **Decision** | A recorded human decision on a solution: who decided, when, why and what. Decisions are appended and never changed. A later decision supersedes an earlier one. A gate pass may carry conditions. | The process that asked for it (`asking-process`) |

**Writers are roles.** `assess` is the intake and approval process, `risk-sizer` sizes a solution, says whether its AI risk was graded, sets its AI tier and keeps its review schedule, `remediation` retires or changes solutions, and a `recorder` is whatever discovered or entered an asset. An implementation maps each role to its own process.

The registry does not hold exposures, ratings, value figures, architecture patterns, regulatory obligations or fingerprints. Those stay with the tools that work them out, and refer to a solution or asset by its registry ID.

## IDs

- Every record has a UUID, created by the writer that creates the record. An ID is never reused or changed.
- People and teams are identified by **Microsoft Entra object ID** only. The contract holds no names or email addresses. A reader resolves an ID to a name through Microsoft Entra, under its own permissions.
- A collector keeps its own key for an asset in `recorded.sourceKey`, so it can match its local copy to the registry record.
- `refs` on a decision are opaque strings naming records in other systems, in whatever form those systems use.

## Statuses

| From | To | Writer | Decision needed |
|---|---|---|---|
| proposed | approved | assess | gate: pass |
| proposed | retired | assess | gate: refuse |
| proposed | retired | assess | gate: redirect that names the solution it duplicates |
| proposed | retired | assess | status: accept, when the owner withdraws the idea |
| approved | in_build | assess | route: accept |
| approved | retired | assess | status: accept |
| in_build | live | assess | status: accept |
| in_build | retired | remediation | status: accept |
| live | under_review | risk-sizer | none. A re-check pauses it, as the organisation's settings say. |
| under_review | live | risk-sizer | recheck: confirmed_unchanged, size_up or size_down |
| under_review | retired | remediation | status: accept |
| live | retired | remediation | status: accept |

A gate **redirect** means one of two things:

- **Not yet.** The decision says what it is waiting for in `waitingFor`, and the solution stays `proposed`.
- **A duplicate.** The decision has no `waitingFor`, and its `refs` include the ID of the existing solution it duplicates. The solution is retired.

The registry records a pause (`reviewState.paused`). It doesn't enforce one: stopping new sharing is an action for the platform administrator.

## Gate conditions

A gate pass may carry a list of `conditions`. Each one has the condition's `text`, when it is `due` (`beforeBuild` or `beforeGoLive`), and the `ownerRole` that must meet it: a role name, never a person. Readers number them COND-1, COND-2 and so on, in the order given.

Like the rest of a decision, conditions never change once recorded. Whether a condition has been met is tracked by the tool that reads it, not by the registry.

## Size and AI tier

`size` is the solution's effective size. `aiCouncil` says whether the solution goes to the organisation's AI Council for review. It is empty until the solution is sized.

An organisation may size its solutions without grading the AI risk of those that use AI. `aiAssessed` says which happened, so that an AI solution nobody graded is never mistaken for one with no AI:

| `aiAssessed` | Meaning | `aiTier` |
|---|---|---|
| `true` | AI, fully graded | S to XL |
| `false` | AI, not graded | Empty, or XL when the EU AI Act Annex III check sets it |
| empty | The risk check has not said the solution is AI | Empty |

`size` is never lower than `aiTier`.

**To tell whether a solution is AI, read `aiAssessed`, not `aiTier`.** It is AI when `aiAssessed` is set, whether true or false. An empty `aiTier` doesn't mean there is no AI.

0.2.0 data has no `aiAssessed`. There, a solution with an `aiTier` is AI, but one without may be AI too.

## Rules the schema can't express

`check.js` enforces these as well as the schema:

- **R1**: IDs are unique across all entities.
- **R2**: Every reference resolves.
- **R3**: Each solution has exactly one current owner.
- **R4**: A decision's outcome fits its kind. A redirect either says what it waits for or names another solution that it duplicates. Only a redirect may say what it waits for.
- **R5**: A proposed link has no decider. A confirmed, rejected or ended link has one.
- **R6**: A solution is `paused` exactly when it is `under_review`, and it is under review only while it has an open re-check.
- **R7**: A link never joins live data to synthetic or fixture data.
- **R9**: A solution that is approved or later has a size.
- **R10**: A solution that is approved or later has a gate pass decision.
- **R11**: Only a gate pass carries conditions.
- **R12**: A retired solution has a decision that allows it: a gate refuse, a duplicate redirect, or a status accept.
- **R13**: A solution with an AI tier has a size no lower than that tier.
- **R14**: A solution whose AI risk was graded (`aiAssessed` true) has an AI tier.
- **R15**: A solution whose AI risk was not graded (`aiAssessed` false) has no AI tier, or an AI tier of XL.
- **R16**: A solution with an AI tier has `aiAssessed` set. In 0.2.0 data this is a warning.
- **R17**: A solution whose AI risk was not graded goes to the AI Council only with an AI tier of XL.

`check.js` can also check a 0.2.0 document, so that data can move to 0.3.0 in its own time. The same rules apply, except that R16 only warns, and a 0.2.0 document can't use `aiAssessed`, which is new in 0.3.0.

## Proposals

Any tool may read any record. A tool that wants to change a fact it doesn't own sends a proposal, and the fact's writer, or a person, accepts or rejects it. So far the asset link is the only proposal with its own state (`proposed`). The shape of a general proposal is still open.

## Versioning

The contract uses semantic versioning:

- **Patch:** wording only.
- **Minor:** something new that is optional, so existing readers keep working.
- **Major:** a removal, a rename, a new required field, or a narrowed value list.

Every document states its `contractVersion`. Each release is a git tag, such as `v0.1.0`, and the schema's `$id` points to the file at that tag. Before 1.0.0, a minor version may also break things; the changelog says when it does.

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

From [Empower Your World](https://www.empoweryour.world/).
