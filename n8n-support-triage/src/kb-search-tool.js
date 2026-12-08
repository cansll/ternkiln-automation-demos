// Code tool "search_knowledge_base" for the AI agent. The agent calls it with a short search text; it returns
// up to two matching articles (id, title, summary) as JSON. Read only: no network, no files, no secrets.
// The search text comes from the model, so it is treated as untrusted: type checked and cut.
const ARTICLES = []; // filled in by scripts/build-workflow.mjs from sample-data/knowledge-base.json

// With an input schema n8n passes the arguments as an object ({ query }); without one, as a string.
const input = query && typeof query === 'object' ? query.query : query;
const text = typeof input === 'string' ? input.slice(0, 200).toLowerCase() : '';
const words = text.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
const ranked = ARTICLES
  .map((a) => ({ a, score: a.keywords.filter((k) => words.includes(k)).length }))
  .filter((r) => r.score > 0)
  .sort((x, y) => y.score - x.score)
  .slice(0, 2)
  .map(({ a }) => ({ id: a.id, title: a.title, summary: a.summary }));
return ranked.length ? JSON.stringify(ranked) : 'No matching article.';
