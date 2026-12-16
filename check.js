#!/usr/bin/env node
// Checks the tenant registry contract: the schema itself, the valid examples,
// and a set of broken copies that must fail. No dependencies: node check.js
// To check your own document instead: node check.js <file.json>
'use strict';
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const schema = JSON.parse(fs.readFileSync(path.join(dir, 'tenant-registry.schema.json'), 'utf8'));

// ---- A small JSON Schema validator: only the keywords this schema uses ----
const SUPPORTED = new Set(['$schema', '$id', 'title', 'description', '$ref', '$defs', 'type', 'enum', 'required',
  'properties', 'additionalProperties', 'items', 'minItems', 'minLength', 'maxLength', 'pattern', 'format']);
const FORMATS = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  date: /^\d{4}-\d{2}-\d{2}$/,
  'date-time': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/,
};
function resolve(ref) {
  if (!ref.startsWith('#/')) throw new Error('Only local $ref is supported: ' + ref);
  return ref.slice(2).split('/').reduce((o, k) => o[k], schema);
}
function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}
function validate(s, v, at, errs) {
  for (const k of Object.keys(s)) {
    if (!SUPPORTED.has(k) && !k.startsWith('x-')) throw new Error(`Schema keyword not supported by check.js: ${k} at ${at}`);
  }
  if (s.$ref) validate(resolve(s.$ref), v, at, errs);
  if (s.type) {
    const types = [].concat(s.type);
    const t = typeOf(v);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) {
      errs.push(`${at}: expected ${types.join('|')}, got ${t}`);
      return;
    }
  }
  if (s.enum && !s.enum.some(e => e === v)) errs.push(`${at}: ${JSON.stringify(v)} not in enum`);
  if (typeof v === 'string') {
    if (s.minLength !== undefined && v.length < s.minLength) errs.push(`${at}: shorter than ${s.minLength}`);
    if (s.maxLength !== undefined && v.length > s.maxLength) errs.push(`${at}: longer than ${s.maxLength}`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${at}: does not match pattern`);
    if (s.format) {
      if (!FORMATS[s.format]) throw new Error('Unknown format ' + s.format);
      if (!FORMATS[s.format].test(v)) errs.push(`${at}: not a valid ${s.format}`);
    }
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) errs.push(`${at}: fewer than ${s.minItems} items`);
    if (s.items) v.forEach((x, i) => validate(s.items, x, `${at}[${i}]`, errs));
  }
  if (typeOf(v) === 'object') {
    for (const r of s.required || []) if (!(r in v)) errs.push(`${at}: missing ${r}`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && s.properties[k]) validate(s.properties[k], x, `${at}.${k}`, errs);
      else if (s.additionalProperties === false) errs.push(`${at}: unexpected property ${k}`);
    }
  }
}

// ---- Rules the schema can't express ----
const SIZES = ['S', 'M', 'L', 'XL'];
// Earlier versions whose documents can still be checked. Where a rule is new since then, they get a warning.
const OLDER = ['0.2.0'];
const OUTCOMES = {
  gate: ['pass', 'redirect', 'refuse'],
  recheck: ['confirmed_unchanged', 'size_up', 'size_down'],
};
function rules(doc, errs, warns) {
  const older = OLDER.includes(doc.contractVersion);
  if (!older && doc.contractVersion !== schema['x-contract-version']) {
    errs.push(`contractVersion ${doc.contractVersion} does not match the schema's ${schema['x-contract-version']}`);
  }
  const sol = doc.solutions || [], own = doc.owners || [], ast = doc.assets || [];
  const lnk = doc.assetLinks || [], dec = doc.decisions || [];
  const ids = new Set();
  for (const r of [...sol, ...own, ...ast, ...lnk, ...dec]) {
    if (ids.has(r.id)) errs.push(`R1 duplicate id ${r.id}`);
    ids.add(r.id);
  }
  const sById = new Map(sol.map(s => [s.id, s]));
  // A duplicate: a gate redirect with no waitingFor whose refs name another solution in the registry.
  const isDuplicate = d => d.kind === 'gate' && d.outcome === 'redirect' && !d.waitingFor &&
    (d.refs || []).some(r => r !== d.solutionId && sById.has(r));
  const aById = new Map(ast.map(a => [a.id, a]));
  for (const o of own) if (!sById.has(o.solutionId)) errs.push(`R2 owner ${o.id} refers to unknown solution`);
  for (const d of dec) if (!sById.has(d.solutionId)) errs.push(`R2 decision ${d.id} refers to unknown solution`);
  for (const l of lnk) {
    if (!sById.has(l.solutionId)) errs.push(`R2 link ${l.id} refers to unknown solution`);
    if (!aById.has(l.assetId)) errs.push(`R2 link ${l.id} refers to unknown asset`);
  }
  for (const s of sol) {
    const current = own.filter(o => o.solutionId === s.id && o.role === 'owner' && !o.validTo);
    if (current.length !== 1) errs.push(`R3 solution ${s.id} has ${current.length} current owners, needs exactly 1`);
    const rs = s.reviewState;
    if (rs && rs.paused !== (s.status === 'under_review')) {
      errs.push(`R6 solution ${s.id}: paused is ${rs.paused} but status is ${s.status}`);
    }
    if (s.status === 'under_review' && rs && rs.openRechecks.length === 0) {
      errs.push(`R6 solution ${s.id} is under review with no open re-check`);
    }
    if (['approved', 'in_build', 'live', 'under_review'].includes(s.status) && !s.size) {
      errs.push(`R9 solution ${s.id} is ${s.status} but has no size`);
    }
    if (['approved', 'in_build', 'live', 'under_review'].includes(s.status) &&
        !dec.some(d => d.solutionId === s.id && d.kind === 'gate' && d.outcome === 'pass')) {
      errs.push(`R10 solution ${s.id} is ${s.status} with no gate pass decision`);
    }
    if (s.status === 'retired' && !dec.some(d => d.solutionId === s.id &&
        ((d.kind === 'gate' && d.outcome === 'refuse') || isDuplicate(d) || (d.kind === 'status' && d.outcome === 'accept')))) {
      errs.push(`R12 solution ${s.id} is retired with no refuse, duplicate redirect or status decision`);
    }
    if (s.aiTier && (!s.size || SIZES.indexOf(s.size) < SIZES.indexOf(s.aiTier))) {
      errs.push(`R13 solution ${s.id}: size ${s.size} is lower than its AI tier ${s.aiTier}`);
    }
    if (older && 'aiAssessed' in s) {
      errs.push(`solution ${s.id} has aiAssessed, which contract ${doc.contractVersion} does not have`);
    }
    if (s.aiAssessed === true && !s.aiTier) {
      errs.push(`R14 solution ${s.id}: its AI risk was graded but it has no AI tier`);
    }
    if (s.aiAssessed === false && s.aiTier && s.aiTier !== 'XL') {
      errs.push(`R15 solution ${s.id}: its AI risk was not graded, so its AI tier can only be empty or XL, not ${s.aiTier}`);
    }
    if (s.aiTier && typeof s.aiAssessed !== 'boolean') {
      (older ? warns : errs).push(`R16 solution ${s.id} has an AI tier but aiAssessed is not set`);
    }
    if (s.aiCouncil === true && s.aiAssessed === false && s.aiTier !== 'XL') {
      errs.push(`R17 solution ${s.id}: its AI risk was not graded, so it goes to the AI Council only with an AI tier of XL`);
    }
  }
  for (const l of lnk) {
    const decided = l.state !== 'proposed';
    if (decided && (!l.decidedBy || !l.decidedAt)) errs.push(`R5 link ${l.id} is ${l.state} but has no decidedBy/decidedAt`);
    if (!decided && (l.decidedBy || l.decidedAt)) errs.push(`R5 link ${l.id} is proposed but has a decision`);
    const s = sById.get(l.solutionId), a = aById.get(l.assetId);
    if (s && a && s.dataSet && a.dataSet !== s.dataSet) errs.push(`R7 link ${l.id} mixes ${a.dataSet} and ${s.dataSet} data`);
  }
  for (const d of dec) {
    const allowed = OUTCOMES[d.kind] || ['accept', 'reject'];
    if (!allowed.includes(d.outcome)) errs.push(`R4 decision ${d.id}: outcome ${d.outcome} not allowed for kind ${d.kind}`);
    if (d.waitingFor && d.outcome !== 'redirect') errs.push(`R4 decision ${d.id}: waitingFor only applies to a redirect`);
    if (d.outcome === 'redirect' && !d.waitingFor && !isDuplicate(d)) {
      errs.push(`R4 decision ${d.id}: a redirect must say what it waits for, or name the solution it duplicates`);
    }
    if (d.conditions && !(d.kind === 'gate' && d.outcome === 'pass')) {
      errs.push(`R11 decision ${d.id}: conditions only apply to a gate pass`);
    }
  }
}

// A document passes when errs is empty. warns never fail it.
function check(doc) {
  const errs = [], warns = [];
  validate(schema, doc, '$', errs);
  if (errs.length === 0) rules(doc, errs, warns);
  return { errs, warns };
}

// ---- Check one document: node check.js <file.json> ----
if (process.argv[2]) {
  const { errs, warns } = check(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
  for (const w of warns) console.log(`warning  ${w}`);
  for (const e of errs) console.log(`FAIL  ${e}`);
  console.log(`${errs.length ? 'Not valid' : 'Valid'}: ${errs.length} failed, ${warns.length} warning(s)`);
  process.exit(errs.length ? 1 : 0);
}

// ---- The schema's own consistency ----
function checkSchema() {
  const errs = [];
  const WRITERS = new Set(['assess', 'risk-sizer', 'remediation', 'recorder', 'proposer', 'solution-owner',
    'asking-process', 'any-writer', 'by-transition']);
  (function walk(s, at) {
    if (!s || typeof s !== 'object') return;
    if (s['x-writer'] && !WRITERS.has(s['x-writer'])) errs.push(`${at}: unknown writer ${s['x-writer']}`);
    for (const [k, v] of Object.entries(s)) if (typeof v === 'object') walk(v, `${at}/${k}`);
  })(schema, '#');
  for (const name of ['solution', 'owner', 'asset', 'assetLink', 'decision']) {
    for (const [k, p] of Object.entries(schema.$defs[name].properties)) {
      if (!p['x-writer']) errs.push(`${name}.${k} has no x-writer`);
    }
  }
  const st = schema.$defs.solutionStatus;
  // A status change may be listed once per decision that allows it, but always with the same one writer.
  const writerOf = new Map(), seen = new Set();
  for (const t of st['x-transitions']) {
    if (!st.enum.includes(t.from) || !st.enum.includes(t.to)) errs.push(`transition ${t.from}->${t.to} uses an unknown status`);
    if (!WRITERS.has(t.writer)) errs.push(`transition ${t.from}->${t.to} has unknown writer ${t.writer}`);
    const key = t.from + '>' + t.to;
    if (writerOf.has(key) && writerOf.get(key) !== t.writer) errs.push(`transition ${key} has two writers (one writer per transition)`);
    writerOf.set(key, t.writer);
    const full = key + '>' + t.decision;
    if (seen.has(full)) errs.push(`transition ${key} on ${t.decision} listed twice`);
    seen.add(full);
  }
  for (const s of st.enum) {
    if (s !== 'proposed' && !st['x-transitions'].some(t => t.to === s)) errs.push(`status ${s} cannot be reached`);
  }
  return errs;
}

// ---- Broken copies that must fail, each for a stated reason ----
const clone = o => JSON.parse(JSON.stringify(o));
const BROKEN = [
  ['unknown status', d => { d.solutions[0].status = 'paused'; }, 'not in enum'],
  ['size outside S to XL', d => { d.solutions[0].size = 'XXL'; }, 'not in enum'],
  ['owner by email, not object ID', d => { d.owners[1].personId = 'someone@example.com'; }, 'not a valid uuid'],
  ['extra field on a solution', d => { d.solutions[0].exposureCount = 3; }, 'unexpected property exposureCount'],
  ['asset without a recorded method', d => { delete d.assets[0].recorded.method; }, 'missing method'],
  ['duplicate id', d => { d.assets[1].id = d.assets[0].id; }, 'R1 duplicate id'],
  ['link to an unknown asset', d => { d.assetLinks[0].assetId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'; }, 'R2 link'],
  ['two current owners', d => { d.owners[0].validTo = null; }, 'R3'],
  ['no current owner', d => { d.owners[2].validTo = '2026-11-21T00:00:00Z'; }, 'R3'],
  ['gate outcome on a recheck', d => { d.decisions[0].kind = 'recheck'; }, 'R4'],
  ['redirect without waitingFor', d => { delete d.decisions[1].waitingFor; }, 'R4'],
  ['confirmed link with no decider', d => { d.assetLinks[0].decidedBy = null; }, 'R5'],
  ['proposed link with a decider', d => { d.assetLinks[2].decidedBy = d.owners[1].personId; d.assetLinks[2].decidedAt = '2026-12-01T00:00:00Z'; }, 'R5'],
  ['paused but live', d => { d.solutions[0].reviewState.paused = true; }, 'R6'],
  ['under review, not paused', d => { d.solutions[0].status = 'under_review'; }, 'R6'],
  ['live data linked to synthetic', d => { d.assets[1].dataSet = 'live'; }, 'R7'],
  ['live with no size', d => { d.solutions[0].size = null; }, 'R9'],
  ['approved with no gate pass', d => { d.solutions[1].status = 'approved'; }, 'R10'],
  ['condition with an unknown due point', d => { d.decisions[3].conditions[0].due = 'someday'; }, 'not in enum'],
  ['condition with no owner role', d => { delete d.decisions[3].conditions[0].ownerRole; }, 'missing ownerRole'],
  ['empty conditions list', d => { d.decisions[3].conditions = []; }, 'fewer than 1 items'],
  ['conditions on a redirect', d => { d.decisions[1].conditions = clone(d.decisions[3].conditions); }, 'R11'],
  ['redirect with neither waitingFor nor a duplicate', d => { delete d.decisions[4].refs; }, 'R4'],
  ['redirect naming only itself', d => { d.decisions[4].refs = [d.decisions[4].solutionId]; }, 'R4'],
  ['retired with only a not-yet redirect', d => { d.decisions[4].waitingFor = 'A later quarter.'; }, 'R12'],
  ['retired with no decision', d => { d.decisions.splice(5, 1); }, 'R12'],
  ['AI tier above the effective size', d => { d.solutions[3].aiTier = 'L'; }, 'R13'],
  ['AI tier with no size', d => { d.solutions[1].aiTier = 'S'; d.solutions[1].size = null; }, 'R13'],
  ['AI Council route as text', d => { d.solutions[3].aiCouncil = 'yes'; }, 'expected boolean|null'],
  ['AI graded as text', d => { d.solutions[3].aiAssessed = 'yes'; }, 'expected boolean|null'],
  ['AI graded, with no AI tier', d => { d.solutions[3].aiTier = null; }, 'R14'],
  ['AI not graded, with a tier of S', d => { d.solutions[6].aiTier = 'S'; }, 'R15'],
  ['AI not graded, with a tier of L', d => { d.solutions[7].aiTier = 'L'; }, 'R15'],
  ['AI tier with aiAssessed missing', d => { delete d.solutions[3].aiAssessed; }, 'R16'],
  ['AI tier with aiAssessed empty', d => { d.solutions[3].aiAssessed = null; }, 'R16'],
  ['AI not graded, sent to the AI Council with no tier', d => { d.solutions[6].aiCouncil = true; }, 'R17'],
  ['0.2.0 data with a field from 0.3.0', d => { d.contractVersion = '0.2.0'; }, 'has aiAssessed, which contract 0.2.0 does not have'],
  ['contract version too old to check', d => { d.contractVersion = '0.1.0'; }, 'contractVersion'],
  ['wrong contract version', d => { d.contractVersion = '9.9.9'; }, 'contractVersion'],
];

// ---- Data from an earlier version: it passes, and the warnings say what to update ----
function asOlder(d) {
  d.contractVersion = '0.2.0';
  for (const s of d.solutions) delete s.aiAssessed;
  return d;
}

let failed = 0, passed = 0;
function report(ok, label, detail) {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${!ok && detail ? '\n      ' + detail : ''}`);
}

const schemaErrs = checkSchema();
report(schemaErrs.length === 0, 'schema: every field has one writer; transitions are consistent', schemaErrs.join('\n      '));

const validDir = path.join(dir, 'examples', 'valid');
const examples = fs.readdirSync(validDir).filter(f => f.endsWith('.json'));
let base = null;
for (const f of examples) {
  const doc = JSON.parse(fs.readFileSync(path.join(validDir, f), 'utf8'));
  if (!base) base = doc;
  const { errs, warns } = check(doc);
  report(errs.length === 0 && warns.length === 0, `valid: ${f}`, [...errs, ...warns].join('\n      '));
}
for (const [label, mutate, expect] of BROKEN) {
  const doc = clone(base);
  mutate(doc);
  const { errs } = check(doc);
  report(errs.some(e => e.includes(expect)), `rejects: ${label}`,
    errs.length ? `expected "${expect}", got: ${errs.join('; ')}` : 'no error raised');
}
{
  const doc = asOlder(clone(base));
  const tiered = doc.solutions.filter(s => s.aiTier);
  const { errs, warns } = check(doc);
  report(errs.length === 0 && tiered.length > 0 && warns.length === tiered.length &&
    tiered.every(s => warns.some(w => w.startsWith(`R16 solution ${s.id} `))),
    'warns, and passes: 0.2.0 data with an AI tier and no aiAssessed',
    `errors: ${errs.join('; ') || 'none'}; warnings: ${warns.join('; ') || 'none'}`);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
