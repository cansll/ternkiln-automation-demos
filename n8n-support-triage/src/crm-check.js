// Code node "CRM: check response" (mode: Run Once for All Items). Reads one answer of the CRM list endpoint
// GET {crm_base_url}/customers?email=...&page=N and decides the next step for this ticket:
//   2xx            -> keep the records for this sender; next page if the CRM reports one (up to crm_max_pages)
//   429 or 5xx     -> wait and try again (Retry-After if the CRM sends one, otherwise 1 s, 2 s, 4 s ...),
//                     up to crm_max_attempts tries per page
//   anything else  -> stop with a readable message in crm_note; the ticket goes on without CRM data
// The CRM answer is data, not instructions: only id, plan and account status are kept, cut and made spreadsheet safe.
const settings = $('Settings').first().json;
const req = $('CRM: request page').first().json; // this ticket and its lookup state, as sent with the request
const res = $input.first().json;

const int = (v, min, max, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const MAX_PAGES = int(settings.crm_max_pages, 1, 20, 5);
const MAX_ATTEMPTS = int(settings.crm_max_attempts, 1, 6, 3);
const MAX_WAIT = 30;
const FORMULA_START = /^[=+\-@\t\r]/;
const clean = (v, max = 64) => {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const s = String(v).replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, max);
  return FORMULA_START.test(s) ? `'${s}` : s;
};

const crm = { ...req.crm, matches: Array.isArray(req.crm.matches) ? req.crm.matches.slice() : [] };
const code = Number(res.statusCode) || 0;
const where = `GET /customers page ${crm.page}`;

if (code >= 200 && code < 300) {
  const body = res.body && typeof res.body === 'object' ? res.body : null;
  const list = body && Array.isArray(body.data) ? body.data : null;
  crm.pages_read += 1;
  if (!list) {
    Object.assign(crm, { next: 'done', status: 'error', note: `CRM lookup failed: ${where} answered without a "data" list.` });
  } else {
    for (const rec of list.slice(0, 100)) {
      if (!rec || typeof rec !== 'object') continue;
      const email = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
      if (email && email !== req.email) continue; // only records of this sender
      if (crm.matches.length < 20) crm.matches.push({ id: clean(rec.id), plan: clean(rec.plan, 32), account_status: clean(rec.account_status, 32) });
    }
    const next = Number.parseInt(body.next_page, 10);
    if (Number.isFinite(next) && next > crm.page && crm.pages_read < MAX_PAGES) {
      Object.assign(crm, { next: 'fetch', page: next, attempt: 0 });
    } else {
      const capped = Number.isFinite(next) && next > crm.page;
      Object.assign(crm, {
        next: 'done',
        status: crm.matches.length ? 'found' : 'not_found',
        note: capped ? `stopped after ${MAX_PAGES} pages (crm_max_pages)` : '',
      });
    }
  }
} else if (code === 429 || code >= 500) {
  if (crm.attempt < MAX_ATTEMPTS) {
    const headers = res.headers && typeof res.headers === 'object' ? res.headers : {};
    const retryAfter = Number.parseInt(headers['retry-after'], 10);
    const wait = Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : 2 ** (crm.attempt - 1);
    Object.assign(crm, { next: 'wait', wait_seconds: Math.min(MAX_WAIT, Math.max(1, wait)) });
  } else {
    Object.assign(crm, {
      next: 'done', status: 'error',
      note: `CRM lookup failed: ${where} answered HTTP ${code} ${clean(res.statusMessage, 40)} ${crm.attempt} times. Check that the CRM is up; the ticket was triaged without CRM data.`.replace(/\s+/g, ' '),
    });
  }
} else if (code === 401 || code === 403) {
  Object.assign(crm, { next: 'done', status: 'error', note: `CRM refused the API key (HTTP ${code}). Check the "CRM API key" Header Auth credential on "CRM: get customers".` });
} else if (code) {
  Object.assign(crm, { next: 'done', status: 'error', note: `CRM lookup failed: ${where} answered HTTP ${code}. Check crm_base_url in Settings.` });
} else {
  const raw = res.error && typeof res.error === 'object' ? res.error.message : res.error;
  Object.assign(crm, { next: 'done', status: 'error', note: `CRM lookup failed: could not reach ${clean(settings.crm_base_url, 120)} (${clean(raw, 120) || 'no answer'}). Check crm_base_url in Settings.` });
}
return [{ json: { ...req, crm } }];
