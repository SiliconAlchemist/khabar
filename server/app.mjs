import http from 'node:http';
import { createAnalyzer } from './analyses.mjs';
import { feed, seedEdition } from './edition.mjs';
import { handlePost } from './posts.mjs';
import { publishedReview } from './editorial.mjs';
import { noAvailability, storyCoverage } from './story-availability.mjs';
import { listSources } from './catalog.mjs';
import { servePage } from './static.mjs';
import { newsroom } from './newsroom-api.mjs';
import { wire,wireText,sourceReport } from './wire.mjs';

export function createApp(db, { port, addresses = [], preview = false }) {
  if (!preview) seedEdition(db);
  const allowedHosts = new Set(['127.0.0.1', 'localhost', ...addresses].map(host => `${host}:${port}`));
  const analyze = createAnalyzer(db);
  const publicOrigin = process.env.KHABAR_PUBLIC_ORIGIN ? new URL(process.env.KHABAR_PUBLIC_ORIGIN) : null;
  if (publicOrigin) {
    if (publicOrigin.protocol !== 'https:') throw new Error('KHABAR_PUBLIC_ORIGIN must use HTTPS');
    allowedHosts.add(publicOrigin.host);
  }
  return http.createServer(async (req, res) => {
    function send(status, body) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    }
    try {
      const host = req.headers.host;
      if (!allowedHosts.has(host)) return send(403, { error: 'Unknown host' });
      const origin = host === publicOrigin?.host ? publicOrigin.origin : 'http://' + host;
      if (req.headers.origin && req.headers.origin !== origin) return send(403, { error: 'Unexpected origin' });
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET') {
        if (url.pathname === '/health') return send(200, { status: 'ok', ...(preview ? {run:process.env.KHABAR_PREVIEW_RUN} : {}) });
        if (url.pathname === '/api/wire') return send(200,{items:wire(db,url.searchParams.get('view') ?? '')});
        if (url.pathname === '/api/report') {
          const report=sourceReport(db,url.searchParams.get('url'));
          return report ? send(200,report) : send(404,{error:'Report unavailable'});
        }
        const wireRoute=/^\/api\/wire\/([a-f0-9-]{36})$/.exec(url.pathname);
        if (wireRoute) {
          const source=wireText(db,wireRoute[1]);
          return source ? send(200,source) : send(404,{error:'Source text unavailable'});
        }
        if (url.pathname === '/api/investigations') {
          const index = storyCoverage(db);
          const stories = feed(db).map(card => ({...card, availability: index.story(card.id)?.availability ?? noAvailability}));
          const curated=new Set(stories.map(s=>s.url));
          const reports=wire(db,'',index).filter(item=>!curated.has(item.url) &&
            (item.availability.hasTimeline || item.availability.hasPerspectives || publishedReview(db,'source:'+item.url)));
          return send(200,{stories,reports});
        }
        if (url.pathname === '/api/feed') {
          const index = storyCoverage(db);
          const stories = feed(db, url.searchParams.get('q') ?? '',Object.fromEntries(url.searchParams))
            .map(card => ({...card, availability: index.story(card.id)?.availability ?? noAvailability}));
          return send(200, { stories });
        }
        const route = /^\/api\/stories\/([a-z0-9-]+)$/.exec(url.pathname);
        if (route) {
          const story = storyCoverage(db).story(route[1]);
          return story ? send(200, story) : send(404, { error: 'Story not found' });
        }
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && await servePage(req, res)) return;
      if (preview) return send(404,{error:'Route unavailable in edition preview'});
      if (url.pathname === '/posts' || url.pathname.startsWith('/posts/')) {
        if (host === publicOrigin?.host || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
          return send(403, { error: 'Source analysis is available on the host PC.' });
        }
        if (req.method === 'GET' && url.pathname === '/posts/catalog') return send(200, { sources: listSources(db) });
        return await handlePost(req, send, db, analyze);
      }
      if (url.pathname.startsWith('/api/')) return await newsroom(req,res,send,db,url);
      send(404, { error: 'Unknown route' });
    } catch (error) {
      if (error.status === 429) res.setHeader('Retry-After','3600');
      send(error.status ?? 500, { error: error.status ? error.message : 'Internal server error' });
    }
  });
}
