import { identifySource } from './catalog.mjs';
import { publishedReview, withEditorialReview } from './editorial.mjs';
import { visibleStories, visibleStoryInputs } from './edition.mjs';
import { perspectiveGroups, timelineEvents } from '../web/shared/investigation-content.js';

// These curated links are related reporting, alongside the primary records in Sources.
// Check each against the current revision so removing a link also removes its membership.
const curatedReports = {
  'delhi-air': [
    'https://www.ndtv.com/video/pollution-crisis-beyond-delhi-s-borders-how-loni-residents-are-battling-dangerous-air-pollution-1189087',
    'https://www.reuters.com/business/environment/delhi-air-quality-deteriorates-revellers-mark-diwali-with-illegal-fireworks-2026-11-09/',
    'https://indianexpress.com/article/cities/delhi/firecrackers-71-percent-delhi-pm25-diwali-night-10958077/',
    'https://www.hindustantimes.com/cities/delhi-news/delhis-aqi-improves-to-239-remains-in-poor-category-for-fourth-day-101795361443789.html'
  ],
  'rohingya-icj-judgment': ['https://www.channelnewsasia.com/asia/justice-finally-being-served-rohingya-widow-hears-myanmar-genocide-ruling-refugee-camp-6566196'],
  'manhattan-toll': [
    'https://www.amny.com/news/congestion-pricing-27-million-fewer-vehicles/',
    'https://apnews.com/article/cbd1d520ccbfbeb68d248e9d2ed3bd62',
    'https://abc7ny.com/amp/post/small-businesses-say-customers-will-feel-effects-nyc-congestion-pricing-prices-goods-increase/15778756/',
    'https://westchester.news12.com/2026/01/06/congestionpricing/4wP92E6iJFJOKsFV2YH9nK'
  ],
  'chandrayaan-three-modules': ['https://www.youtube.com/watch?v=DLA_64yz8Ss'],
  'electoral-bond-disclosures': ['https://indianexpress.com/article/explained/explained-law/sc-sbis-application-extension-electoral-bonds-9207859/']
};

function identity(value) {
  try {
    const url = new URL(value);
    if (['www.youtube-nocookie.com', 'youtube-nocookie.com'].includes(url.hostname)) url.hostname = 'www.youtube.com';
    if (['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      url.pathname = url.pathname.replace(/^\/live\//, '/embed/');
    }
    const source = identifySource({url: url.href});
    if (source.kind !== 'article') return source.url;
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || ['fbclid', 'gclid'].includes(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export const noAvailability = Object.freeze({
  memberPostCount: 0, timelineEventCount: 0, perspectiveAngleCount: 0, hasTimeline: false, hasPerspectives: false
});

function sourceRows(story, entries, visibleIds) {
  const citations = new Map((story.citations ?? []).map(citation => [citation.id, citation.url]));
  const usable = url => identity(url) ||
    (typeof url === 'string' && visibleIds.has(/^#story\/([a-z0-9-]+)\/post$/.exec(url)?.[1]));
  return (entries ?? []).flatMap(entry => {
    const url = [entry.url, ...(entry.citationIds ?? []).map(id => citations.get(id))].find(usable);
    return url ? [{...entry, url}] : [];
  });
}

export function storyCoverage(db) {
  const rows = visibleStories(db);
  const visibleIds = new Set(rows.map(story => story.id));
  const wire = new Map(db.prepare(`SELECT url,format,json_extract(metadata,'$.language') AS language
    FROM wire JOIN collected_sources USING(url)`).all().map(row => [identity(row.url), row]));
  const inputs = Map.groupBy(visibleStoryInputs(db), row => row.slug);
  const byId = new Map(), byMember = new Map(), bySource = new Map();
  for (const story of rows) {
    const related = [story.url, story.video?.url, ...story.sources.map(source => source.url),
      ...story.timeline.map(entry => entry.url), ...story.perspectives.map(entry => entry.url)].map(identity).filter(Boolean);
    const declared = story.memberReports ?? [
      ...story.sources.filter(source => source.kind === 'Reporting').map(source => source.url),
      ...(Object.hasOwn(curatedReports, story.id) ? curatedReports[story.id] : [])
        .filter(url => related.includes(identity(url)))
    ];
    const members = new Set(declared.map(identity).filter(url => {
      const item = wire.get(url);
      return url && (!item || (item.format !== 'material' && item.language === 'en'));
    }));
    const reviewed = withEditorialReview(story, publishedReview(db, 'story:' + story.id));
    const timeline = timelineEvents(sourceRows(reviewed, reviewed.timeline, visibleIds));
    const perspectives = sourceRows(reviewed, reviewed.perspectives, visibleIds);
    const perspectiveAngleCount = perspectiveGroups(perspectives).length;
    const memberPostCount = members.size;
    const availability = {memberPostCount, timelineEventCount: timeline.length, perspectiveAngleCount,
      hasTimeline: memberPostCount >= 2 && timeline.length >= 2,
      hasPerspectives: memberPostCount >= 2 && perspectiveAngleCount >= 2};
    const detail = {...reviewed, timeline, perspectives, availability};
    byId.set(story.id, detail);
    for (const url of members) if (!byMember.has(url)) byMember.set(url, detail);
    for (const url of [...related, ...(inputs.get(story.id) ?? []).map(row => identity(row.url))]) {
      if (url && !bySource.has(url)) bySource.set(url, detail);
    }
  }
  return {
    story: id => byId.get(id) ?? null,
    forSource(url) {
      const key = identity(url);
      const member = byMember.get(key);
      const linked = member ?? bySource.get(key);
      if (!linked) return null;
      const {id,title,timeline,perspectives,sources,assessments,citations,editorial,availability} = linked;
      return {id,title,timeline,perspectives,sources,assessments,citations,editorial,
        availability: member ? availability : noAvailability};
    }
  };
}
