import { investigatedSource, sourceCard } from '../pages/wire/index.js';
import { reviewedImage } from '../shared/image-credits.js';
export const readerKey = 'khabar.reader.v1';
export function readReader() {
  let value;
  try {
    value = JSON.parse(localStorage.getItem(readerKey));
  } catch {/* Private browsing. */}
  const data = {
    saved: [],
    liked: [],
    hidden: [],
    journalists: [],
    following: [],
    alerts: [],
    read: [],
    history: [],
    reports: [],
    comments: {},
    seen: {},
    baseline: {},
    name: 'Reader',
    settings: {
      feedQuery: '',
      city: 'New Delhi',
      local: false,
      captions: true,
      muted: true,
      autoplay: false,
      replies: true
    }
  };
  for (const key of Object.keys(data)) {
    if (Array.isArray(data[key])) {
      if (Array.isArray(value?.[key])) data[key] = value[key];
    } else if (typeof data[key] === 'object') {
      if (value?.[key] && typeof value[key] === 'object') data[key] = {
        ...data[key],
        ...value[key]
      };
    } else if (typeof value?.[key] === 'string') data[key] = value[key];
  }
  return data;
}
export const author = p => p.author || p.item?.author || p.publisher || 'Khabar';
export const initials = name => name.trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0]).join('').toUpperCase();
export const topic = p => p.section || p.item?.desk || 'News';
export const imageOf = p => reviewedImage(p.photo) || reviewedImage(p.image) || reviewedImage(p.item?.image);
export const videoOf = p => p.video?.url || (p.item?.format === 'watch' ? p.url : '');
export const formats = p => p.formats || (p.item ? [p.item.format] : videoOf(p) ? ['watch', 'read'] : ['read']);
export const timeOf = p => Date.parse(p.date) || Number(p.item?.discoveredAt) || 0;
export const date = v => v && Number.isFinite(new Date(v).getTime()) ? new Date(v).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
}) : '';
export const unique = list => [...new Set(list)];
export const toggle = (list, key) => list.includes(key) ? list.filter(x => x !== key) : [key, ...list];
export const postUrl = (id, view = 'post') => '#story/' + encodeURIComponent(id) + '/' + view;
export const profileUrl = name => '#profile/' + encodeURIComponent(name);
export function safeLink(value) {
  if (/^#story\/[a-z0-9-]+\/post$/.test(value)) return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export function routeFor(hash) {
  const raw = hash.replace(/^#/, '') || 'home';
  const q = raw.indexOf('?');
  const path = q < 0 ? raw : raw.slice(0, q);
  const [page, slug = '', view = 'post'] = path.split('/');
  let id;
  try {
    id = decodeURIComponent(slug);
  } catch {
    id = '';
  }
  return {
    page,
    id,
    view,
    path,
    params: new URLSearchParams(q < 0 ? '' : raw.slice(q + 1)),
    hash: '#' + raw
  };
}
export function queryRoute(path, params, changes) {
  const next = new URLSearchParams(params);
  for (const [key, val] of Object.entries(changes)) {
    if (val) next.set(key, val);else next.delete(key);
  }
  return '#' + path + (next.size ? '?' + next : '');
}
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
export function eventKey(event) {
  return event.id || event.date + '|' + event.title;
}
export function matchesFilter(p, params) {
  return (!params.get('format') || formats(p).includes(params.get('format'))) && (!params.get('topic') || topic(p) === params.get('topic')) && (!params.has('timeline') || p.availability?.hasTimeline) && (!params.has('perspectives') || p.availability?.hasPerspectives);
}
export function mediaPlayer(value, prefs) {
  const href = safeLink(value);
  if (!href || href.startsWith('#')) return null;
  const u = new URL(href),
    host = u.hostname.replace(/^(www\.|m\.)/, '');
  if (/\.(mp4|webm|ogv)$/i.test(u.pathname)) return {
    native: true,
    src: href
  };
  const id = host === 'youtu.be' ? u.pathname.slice(1) : ['youtube.com', 'youtube-nocookie.com'].includes(host) ? u.searchParams.get('v') || u.pathname.match(/^\/(?:embed|live|shorts)\/([^/]+)/)?.[1] : '';
  if (/^[\w-]{11}$/.test(id || '')) return {
    src: 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1&mute=' + Number(prefs.muted) + '&cc_load_policy=' + Number(prefs.captions)
  };
  if (host === 'instagram.com' && /^\/(reel|p)\/[\w-]+\/?$/.test(u.pathname)) return {
    src: 'https://www.instagram.com' + u.pathname.replace(/\/$/, '') + '/embed/'
  };
  return null;
}
