import {reviewedImage, imageCredit} from '../../../../../shared/image-credits.js';
import {escape, picker, displayDate, icon, sourceLink} from './markup.js';
import {timelineEvents} from '../../../../../shared/investigation-content.js';
import {reportStar} from './report-star.js';
import {materialFigure} from './sources.js';

export function timeline(story) {
  const events = timelineEvents(story.timeline);
  if (!events.length) return '<p class="ix-empty">Dated reporting will appear here as this story develops.</p>';
  const reporting = (story.coverage?.editorial ?? story.editorial)?.basis === 'headlines';
  const threads = [...new Set(events.map(event => event.thread).filter(Boolean))];
  const materials = new Map((story.sources ?? []).map(item => [item.url, item]));
  const threadPicker = threads.length > 1 ? picker('data-ix-thread', 'Follow a timeline thread', [['', 'All threads'], ...threads.map(name => [name, name])]) : '';
  return `<div class="ix-tools"><span class="ix-count" data-ix-events aria-live="polite">${reporting ? events.length+' reports by publication date' : events.length+' '+(events.length === 1 ? 'event' : 'events')}</span>
    ${threadPicker}
    ${picker('data-ix-order', 'Timeline order', [['asc', 'Oldest first'], ['desc', 'Newest first']])}</div>
    <ol class="ix-timeline" aria-label="Story events">${events.map((event, i) => `
      <li class="ix-event" data-ix-index="${i}" data-event-id="${escape(event.id || event.url || i)}"${event.thread ? ` data-thread="${escape(event.thread)}"` : ''}>
        <div class="ix-date">${displayDate(event.date)}</div>
        <details class="ix-event-card"${i === 0 ? ' open' : ''}>
          <summary>${reviewedImage(event.image) ? `<img class="ix-event-preview" src="${escape(event.image)}" alt="" loading="lazy">` : ''}<span>${escape(event.title)}</span>${icon('chevron')}</summary>
          <div class="ix-card-body">${event.image && reviewedImage(event.image) ? '<small>'+imageCredit(reviewedImage(event.image))+'</small>' : ''}<p>${escape(event.detail)}</p>${sourceLink(event.url, 'Event source')}
            ${event.materialUrl && materials.has(event.materialUrl) ? materialFigure(materials.get(event.materialUrl)) : ''}
            ${event.id ? (story.perspectives ?? []).filter(view => view.eventId === event.id).map(view => reportStar(story,view,true)).join('') : ''}</div>
        </details>
      </li>`).join('')}</ol>`;
}
