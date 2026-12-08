// Code node "Prepare CRM lookup" (mode: Run Once for All Items). Runs once per ticket inside "Loop over tickets".
// Decides whether the plain CRM step looks the sender up, and starts the lookup state:
//   crm.next   fetch | done      (read by the "CRM: next step" switch)
//   crm.status pending | skipped | not_configured | error
// Rejected tickets (invalid, duplicate) are never sent to the CRM.
const ELIGIBLE = ['ok', 'unknown_category', 'id_conflict'];
const settings = $('Settings').first().json;
const base = typeof settings.crm_base_url === 'string' ? settings.crm_base_url.trim() : '';

return $input.all().map((item) => {
  const t = item.json;
  let crm;
  if (!ELIGIBLE.includes(t.status)) crm = { next: 'done', status: 'skipped', note: 'not looked up: the ticket was rejected' };
  else if (!base) crm = { next: 'done', status: 'not_configured', note: 'crm_base_url is empty in Settings' };
  else if (!/^https?:\/\/[^\s/]+/i.test(base)) crm = { next: 'done', status: 'error', note: 'crm_base_url in Settings must start with http:// or https://' };
  else crm = { next: 'fetch', status: 'pending', page: 1, attempt: 0, pages_read: 0, wait_seconds: 0, matches: [], note: '' };
  return { json: { ...t, crm } };
});
