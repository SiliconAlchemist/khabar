import { investigatedSource, sourceCard } from '../features/wire/index.js';

export async function request(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) throw Object.assign(new Error('Request failed'), {
    status: r.status
  });
  return r.json();
}
export async function edition() {
  const [feed, wire] = await Promise.all([request('/api/feed'), request('/api/wire')]);
  const items = wire.items.filter(i => i.format !== 'material').map(sourceCard);
  const lookup = new Map([...items, ...feed.stories].map(p => [p.id, p]));
  const seen = new Set();
  const posts = [...feed.stories, ...items].filter(p => !seen.has(p.url) && seen.add(p.url));
  return {
    posts,
    lookup,
    wire: wire.items
  };
}
export async function detail(id, signal) {
  if (id.startsWith('source:')) return investigatedSource(await request('/api/report?url=' + encodeURIComponent(id.slice(7)), {
    signal
  }));
  const story = await request('/api/stories/' + encodeURIComponent(id), {
    signal
  });
  if (story.editorial?.automated && !story.editorial.basis && story.url) {
    const report = await request('/api/report?url=' + encodeURIComponent(story.url), {
      signal
    }).catch(e => {
      if (e.status !== 404) throw e;
    });
    if (report?.article) {
      if (story.sources?.length === 1) story.article = report.article;else story.primaryArticle = report.article;
    }
  }
  return story;
}
