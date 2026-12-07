// Code node "Validate and classify" (mode: Run Once for All Items).
// Deterministic rules, no external calls. Every item leaves with a `status`:
//   ok | unknown_category | id_conflict | duplicate | invalid
// The Switch node after this one routes each status to its own branch.
//
// Ticket fields are untrusted input (anyone who can reach the webhook writes them), so every
// field is type checked, length limited and made safe to open in a spreadsheet before it is
// passed on to the CSV files, the log or a Google Sheet.

const FIELDS = ['ticket_id', 'email', 'name', 'tier', 'subject', 'message'];
const REQUIRED = ['ticket_id', 'email', 'subject', 'message'];
const MAX_LENGTH = { ticket_id: 64, email: 254, name: 120, tier: 32, subject: 200, message: 5000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Letters, digits and . _ : / # - only, starting with a letter or digit (checked after upper-casing).
const TICKET_ID_RE = /^[A-Z0-9][A-Z0-9._:/#-]*$/;
// Sheets, Excel and LibreOffice run a cell that starts with one of these characters as a formula.
const FORMULA_START = /^[=+\-@\t\r]/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const MAX_SEEN = 5000;

// Order matters on a tie: the first category listed wins.
const CATEGORIES = {
  billing: ['invoice', 'charged', 'charge', 'refund', 'payment', 'vat', 'receipt', 'billing'],
  technical: ['crash', 'crashes', 'error', 'bug', 'login', 'password', 'export', 'broken', 'not loading'],
  shipping: ['package', 'tracking', 'shipped', 'delivery', 'damaged', 'replacement', 'courier'],
  account: ['subscription', 'plan', 'upgrade', 'downgrade', 'cancel', 'account', 'profile'],
};
const URGENT = ['urgent', 'asap', 'blocked', 'outage', 'immediately', 'cannot approve'];
const QUESTION_ONLY = ['how do i', 'how can i', 'is it possible'];

const countHits = (text, words) => words.filter((w) => text.includes(w));

// One line of text: whitespace collapsed, control characters removed.
const normalise = (v) => v.replace(/\s+/g, ' ').replace(CONTROL_CHARS, '').trim();

// A leading apostrophe makes a spreadsheet show the value as text instead of running it.
const safeCell = (s) => (FORMULA_START.test(s) ? `'${s}` : s);

// Reads one field. Returns the normalised value (cut to the field limit) and a problem code, if any.
function readField(src, name) {
  const raw = src == null ? undefined : src[name];
  if (raw === undefined || raw === null) return { value: '', problem: REQUIRED.includes(name) ? `missing_${name}` : '' };
  if (typeof raw !== 'string') return { value: '', problem: `invalid_type_${name}` };
  // Cut very large input before the regular expressions run; the extra margin keeps the length check exact.
  const text = normalise(raw.slice(0, MAX_LENGTH[name] * 4 + 64));
  if (text.length > MAX_LENGTH[name] || raw.length > MAX_LENGTH[name] * 4 + 64) {
    return { value: text.slice(0, MAX_LENGTH[name]), problem: `too_long_${name}` };
  }
  if (!text && REQUIRED.includes(name)) return { value: '', problem: `missing_${name}` };
  return { value: text, problem: '' };
}

// Short fingerprint of the sender, so the duplicate check keeps no email address in static data.
function fingerprint(s) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

// "TICKET_ID fingerprint" pairs accepted by earlier production executions
// (persists only while the workflow is active). Ticket ids cannot contain a space.
const store = $getWorkflowStaticData('global');
const seen = Array.isArray(store.seen) ? store.seen.filter((p) => typeof p === 'string') : [];
const sendersById = new Map();
const remember = (id, sender) => {
  if (!sendersById.has(id)) sendersById.set(id, new Set());
  sendersById.get(id).add(sender);
};
for (const pair of seen) {
  const cut = pair.lastIndexOf(' ');
  if (cut > 0) remember(pair.slice(0, cut), pair.slice(cut + 1));
}
const added = [];

const out = [];
for (const item of $input.all()) {
  const json = item && item.json && typeof item.json === 'object' ? item.json : {};
  const src = json.body && typeof json.body === 'object' && !Array.isArray(json.body) ? json.body : json;

  const t = {};
  const problems = [];
  for (const name of FIELDS) {
    const { value, problem } = readField(src, name);
    t[name] = value;
    if (problem) problems.push(problem);
  }
  t.ticket_id = t.ticket_id.toUpperCase();
  t.email = t.email.toLowerCase();
  t.tier = t.tier.toLowerCase() || 'standard';
  const bad = (name) => problems.some((p) => p.endsWith(`_${name}`));
  if (!bad('ticket_id') && !TICKET_ID_RE.test(t.ticket_id)) problems.push('invalid_ticket_id');
  if (!bad('email') && !EMAIL_RE.test(t.email)) problems.push('invalid_email');

  let status;
  let category = '';
  let priority = '';
  let matched = [];
  const sender = fingerprint(t.email);
  const knownSenders = sendersById.get(t.ticket_id);
  if (problems.length) {
    status = 'invalid';
  } else if (knownSenders && knownSenders.has(sender)) {
    // Same id from the same sender: a resend.
    status = 'duplicate';
    problems.push('duplicate_ticket_id');
  } else {
    const text = `${t.subject} ${t.message}`.toLowerCase();
    let best = 0;
    for (const [name, words] of Object.entries(CATEGORIES)) {
      const hits = countHits(text, words);
      if (hits.length > best) {
        best = hits.length;
        category = name;
        matched = hits;
      }
    }
    if (knownSenders) {
      // Same id from another sender. It is not dropped as a duplicate (otherwise anyone who
      // can guess an id could block a real ticket); a person decides in the review queue.
      status = 'id_conflict';
      problems.push('ticket_id_reused');
      category = category || 'unknown';
    } else if (!category) {
      status = 'unknown_category';
      category = 'unknown';
    } else {
      status = 'ok';
    }
    const urgent = countHits(text, URGENT);
    if (urgent.length || t.tier === 'enterprise') priority = 'high';
    else if (countHits(text, QUESTION_ONLY).length) priority = 'low';
    else priority = 'normal';
    matched = matched.concat(urgent);
    remember(t.ticket_id, sender);
    added.push(`${t.ticket_id} ${sender}`);
  }

  const tags = [];
  if (category) tags.push(category);
  if (priority) tags.push(`priority:${priority}`);
  if (t.tier === 'enterprise') tags.push('tier:enterprise');

  out.push({
    json: {
      ticket_id: safeCell(t.ticket_id),
      status,
      category,
      priority,
      problems: problems.join(', '),
      tags: tags.join(', '),
      matched_keywords: matched.join(', '),
      email: safeCell(t.email),
      name: safeCell(t.name),
      tier: safeCell(t.tier),
      subject: safeCell(t.subject),
      message: safeCell(t.message),
    },
  });
}

// Remember accepted tickets so a resend in a later execution is caught as a duplicate.
if (added.length) store.seen = seen.concat(added).slice(-MAX_SEEN);
if (store.seenIds !== undefined) delete store.seenIds; // list kept by version 1.0.0 of this workflow, no longer used

return out;
