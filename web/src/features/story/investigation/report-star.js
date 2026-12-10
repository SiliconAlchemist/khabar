import {reviewedImage, imageCredit} from '../../../../../shared/image-credits.js';
import {escape, displayDate, sourceLink} from './markup.js';

export function reportStar(story, entry, lead = false) {
  const event = story.timeline?.find(item => item.url === entry.url);
  const poster = story.video?.url === entry.url ? story.video.poster : null;
  const photo = story.url === entry.url ? story.photo : null;
  const image = reviewedImage(entry.image || poster?.url || event?.image || photo?.url);
  const initials = (entry.publisher || 'Report').split(/\s+/).slice(0,2).map(word => word[0]).join('');
  const media = image ? `<img loading="lazy" src="${escape(image.url)}" alt="">` : '';
  return `<article class="star-report" data-key="${escape(entry.url || entry.id || entry.headline)}" data-published="${escape(entry.publishedAt || entry.updatedAt || '')}" data-event="${escape(entry.eventId || event?.id || event?.url || '')}" ${lead ? 'data-pinned' : ''}>
    <button type="button" class="star-hit" aria-label="${escape(entry.headline)}"><span class="orb"><span>${escape(initials)}</span>${media}</span></button>
    <button type="button" class="star-caption"><small>${escape(entry.author || entry.publisher)}</small><strong>${escape(entry.headline)}</strong></button>
    <template><small>${escape(entry.publisher)}${entry.publishedAt ? ' · '+displayDate(entry.publishedAt) : ''}</small><h2>${escape(entry.headline)}</h2>
    ${entry.detail ? '<h3>Khabar summary</h3><p>'+escape(entry.detail)+'</p>' : ''}${sourceLink(entry.url, 'Read original at '+(entry.publisher || 'source'))}
    ${image ? '<p><small>'+imageCredit(image)+'</small></p>' : ''}</template></article>`;
}
