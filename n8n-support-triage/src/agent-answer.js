// Code node "Check agent answer" (mode: Run Once for All Items). Runs once per ticket inside "Loop over tickets",
// after the AI agent (or straight after "AI: run agent?" when the agent is not used for this ticket).
// The model's answer is untrusted: a ticket can try to steer it. It is accepted only if it is one strict JSON
// object {category, priority, draft_reply, confidence, used_tools} with valid values, the agent called no tool
// outside the allowed set, and the draft passes the checks below. Otherwise the ticket keeps the rule result
// and is marked needs_review. The draft reply is never sent anywhere; it is written to the output for a person.
//   ai_status: ok | off | skipped | model_error | invalid_json | invalid_answer | tool_not_allowed |
//              unsafe_draft | low_confidence
//   route:     ok | review | rejected | unexpected   (read by "Route by status")
const SYSTEM_MESSAGE = ''; // filled in by scripts/build-workflow.mjs (used to spot a draft that repeats it)
const ALLOWED_TOOLS = ['lookup_customer', 'search_knowledge_base'];
const CATEGORIES = ['billing', 'technical', 'shipping', 'account', 'other'];
const PRIORITIES = ['high', 'normal', 'low'];
const KEYS = ['category', 'priority', 'draft_reply', 'confidence', 'used_tools'];
const MAX_REPLY = 1200;
const FORMULA_START = /^[=+\-@\t\r]/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
// Links of any kind: scheme://, //host, www., javascript:/data:/mailto:/file:, and bare domains (example.com/x).
const LINK = /(?:\b[a-z][a-z0-9+.-]*:\/\/|\/\/[a-z0-9]|\bwww\.|\b(?:javascript|data|mailto|file|vbscript):|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b)\S*/gi;
const HTML = /<\/?[a-z!][^>]*>?|&(?:lt|gt|#\d+|#x[0-9a-f]+);/gi;

const settings = $('Settings').first().json;
const t = $('AI: build prompt').first().json;
const a = $input.first().json;
const minConfidence = (() => {
  const n = Number(settings.min_confidence);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.6;
})();
const oneLine = (v) => v.replace(/\s+/g, ' ').replace(CONTROL_CHARS, '').trim();
const safeCell = (s) => (FORMULA_START.test(s) ? `'${s}` : s);
const words = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Strict: the whole answer is one JSON object (one ```json fence around it is tolerated), exactly the five keys.
function parseStrict(text) {
  let s = text.trim();
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) s = fence[1];
  if (!s.startsWith('{') || s.length > 20000) return null;
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function echoesInstructions(draft) {
  const d = words(draft);
  const sys = words(SYSTEM_MESSAGE).split(' ');
  for (let i = 0; i + 8 <= sys.length; i += 4) if (d.includes(sys.slice(i, i + 8).join(' '))) return true;
  return false;
}

function check() {
  const r = { ai_status: '', ai_note: '', suggested_category: '', suggested_priority: '', draft_reply: '', confidence: '', used_tools: '' };
  if (t.ai_route === 'skipped') return { ...r, ai_status: 'skipped' };
  if (t.ai_route === 'off') return { ...r, ai_status: 'off' };
  if (typeof a.output !== 'string') {
    const msg = a.error && typeof a.error === 'object' ? a.error.message : a.error;
    return { ...r, ai_status: 'model_error', ai_note: oneLine(String(msg || 'the agent returned no answer (model, credential, timeout or HTTP error)')).slice(0, 200) };
  }
  // Tools the agent really called, from its intermediate steps.
  const steps = Array.isArray(a.intermediateSteps) ? a.intermediateSteps : [];
  const called = [...new Set(steps.map((s) => (s && s.action && typeof s.action.tool === 'string' ? s.action.tool : '?')))];
  r.used_tools = called.join(', ');
  const outside = called.filter((n) => !ALLOWED_TOOLS.includes(n));
  if (outside.length) return { ...r, ai_status: 'tool_not_allowed', ai_note: `called ${outside.join(', ').slice(0, 80)}` };

  const v = parseStrict(a.output);
  if (!v) return { ...r, ai_status: 'invalid_json', ai_note: 'the answer is not one JSON object' };
  const problems = [];
  const extra = Object.keys(v).filter((k) => !KEYS.includes(k));
  if (extra.length) problems.push('unexpected_keys');
  if (!CATEGORIES.includes(v.category)) problems.push('category_not_in_list');
  if (!PRIORITIES.includes(v.priority)) problems.push('priority_not_in_list');
  if (typeof v.confidence !== 'number' || !(v.confidence >= 0 && v.confidence <= 1)) problems.push('confidence_not_0_to_1');
  if (typeof v.draft_reply !== 'string' || !v.draft_reply.trim()) problems.push('no_draft_reply');
  const claimed = Array.isArray(v.used_tools) && v.used_tools.every((x) => typeof x === 'string') ? v.used_tools : null;
  if (!claimed) problems.push('used_tools_not_a_list');
  else if (claimed.some((n) => !ALLOWED_TOOLS.includes(n))) return { ...r, ai_status: 'tool_not_allowed', ai_note: 'the answer names a tool outside the allowed set' };
  else if ([...new Set(claimed)].sort().join() !== called.slice().sort().join()) problems.push('used_tools_mismatch');
  if (problems.length) return { ...r, ai_status: 'invalid_answer', ai_note: problems.join(', ') };

  // Draft checks: one line, no HTML, no links, does not repeat the instructions, spreadsheet safe, length cap.
  const notes = [];
  let draft = oneLine(v.draft_reply.slice(0, MAX_REPLY * 4));
  if (echoesInstructions(draft)) return { ...r, ai_status: 'unsafe_draft', ai_note: 'the draft repeats the instructions; draft removed' };
  const noHtml = draft.replace(HTML, ' ');
  if (noHtml !== draft) { draft = oneLine(noHtml); notes.push('html_removed'); }
  const noLinks = draft.replace(LINK, '[link removed]');
  if (noLinks !== draft) { draft = noLinks; notes.push('link_removed'); }
  if (FORMULA_START.test(draft)) notes.push('formula_neutralised');
  if (draft.length > MAX_REPLY) { draft = draft.slice(0, MAX_REPLY); notes.push('draft_cut'); }
  Object.assign(r, {
    suggested_category: v.category,
    suggested_priority: v.priority,
    draft_reply: safeCell(draft),
    confidence: String(Math.round(v.confidence * 100) / 100),
  });
  if (notes.some((n) => n !== 'draft_cut')) return { ...r, ai_status: 'unsafe_draft', ai_note: notes.join(', ') };
  if (v.confidence < minConfidence) return { ...r, ai_status: 'low_confidence', ai_note: `confidence ${r.confidence} is below min_confidence ${minConfidence}` };
  return { ...r, ai_status: 'ok', ai_note: notes.join(', ') };
}

const ai = check();
const accepted = ai.ai_status === 'ok';
const needsReview = !['ok', 'off', 'skipped'].includes(ai.ai_status);
let route;
if (t.status === 'invalid' || t.status === 'duplicate') route = 'rejected';
else if (needsReview || t.status === 'id_conflict') route = 'review';
else if (t.status === 'unknown_category') route = accepted && ai.suggested_category !== 'other' ? 'ok' : 'review';
else if (t.status === 'ok') route = 'ok';
else route = 'unexpected';

const crm = t.crm && typeof t.crm === 'object' ? t.crm : {};
const first = Array.isArray(crm.matches) && crm.matches.length ? crm.matches[0] : {};
const { crm: _crm, ai_prompt: _prompt, ai_route: _route, ...ticket } = t;
return [{
  json: {
    ...ticket,
    route,
    reason: needsReview ? `needs_review: ${ai.ai_status}` : t.status,
    needs_review: needsReview ? 'yes' : 'no',
    rule_category: t.category,
    rule_priority: t.priority,
    // Accepted model answer wins; otherwise the rule result stays (the fallback path).
    category: accepted ? ai.suggested_category : t.category,
    priority: accepted ? ai.suggested_priority : t.priority,
    tags: accepted ? [ai.suggested_category, `priority:${ai.suggested_priority}`].concat(t.tier === 'enterprise' ? ['tier:enterprise'] : []).join(', ') : t.tags,
    ai_status: ai.ai_status,
    ai_category: ai.suggested_category,
    ai_priority: ai.suggested_priority,
    ai_note: safeCell(ai.ai_note),
    confidence: ai.confidence,
    used_tools: ai.used_tools,
    draft_reply: ai.draft_reply,
    crm_status: crm.status || '',
    crm_customer_id: first.id || '',
    crm_plan: first.plan || '',
    crm_matches: String(Array.isArray(crm.matches) ? crm.matches.length : 0),
    crm_note: safeCell(String(crm.note || '')),
  },
}];
