// Code node "Notify: build summary" (mode: Run Once for All Items). One compact JSON summary per run, in the shape
// Slack incoming webhooks accept ({text, blocks}); Discord, Teams workflows and most chat tools take the same
// "text" field. It holds counts and ticket ids only: no email addresses, names or ticket text leave n8n this way.
const items = $input.all().map((i) => i.json);
const count = (f) => items.filter(f).length;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const routed = { ok: count((t) => t.route === 'ok'), review: count((t) => t.route === 'review'), rejected: count((t) => t.route === 'rejected') };
const needsReview = count((t) => t.needs_review === 'yes');
const line = (t) => `${esc(t.ticket_id)}  ${esc(t.route)}  ${esc(t.category)}/${esc(t.priority)}${t.needs_review === 'yes' ? '  needs review' : ''}`;
const list = items.slice(0, 20).map(line);
if (items.length > 20) list.push(`... and ${items.length - 20} more`);
const text = `Support triage run ${$execution.id}: ${items.length} tickets, ${routed.ok} triaged, ${routed.review} for review (${needsReview} need review), ${routed.rejected} rejected.`;
return [{
  json: {
    payload: {
      text,
      blocks: [
        { type: 'section', text: { type: 'mrkdwn', text: esc(text) } },
        { type: 'section', text: { type: 'mrkdwn', text: '```' + list.join('\n') + '```' } },
      ],
    },
  },
}];
