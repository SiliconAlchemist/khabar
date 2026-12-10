import {offersView} from '../../../../../shared/investigation-content.js';
import {escape, icon, sourceLink, storyLink} from './markup.js';
import {timeline} from './timeline.js';
import {perspectives} from './perspectives.js';
import {sources} from './sources.js';
import {factChecks} from './fact-checks.js';

export {factChecks};

const views = {
  timeline: ['Timeline', 'clock'],
  perspectives: ['Perspectives', 'branches'],
  sources: ['Source material', 'folder'],
  'fact-checks': ['Fact checks', 'check']
};

export function renderInvestigation(story, view) {
  if (!Object.hasOwn(views, view)) return '';
  const body = { timeline, perspectives, sources, 'fact-checks': factChecks }[view];
  return `<section class="ix" aria-labelledby="ix-title">
    <div class="ix-heading"><a href="${storyLink(story, 'post')}" class="ix-back">${icon('back')} Back to story</a>
      <h1 id="ix-title">${views[view][0]}</h1><p class="ix-subtitle">${escape(story.title)}</p></div>
    <nav class="ix-tabs" aria-label="Story investigation">${Object.entries(views).filter(([key]) => offersView(story.availability, key)).map(([key, [label, glyph]]) =>
      `<a href="${storyLink(story, key)}"${key === view ? ' aria-current="page"' : ''}>${icon(glyph)}${label}</a>`).join('')}</nav>
    ${story.coverage ? `<p class="ix-subtitle">From the Khabar investigation <a class="text-link" href="${storyLink(story.coverage, view)}">${escape(story.coverage.title)}</a></p>` : ''}
    ${story.editorial ? `<p class="ix-subtitle">Local AI editor · ${escape(story.editorial.model)}. Automated checks compare passages in Khabar’s source collection.</p>` : ''}
    ${body(story)}
    ${view === 'sources' && story.item ? sourceLink(story.url, 'Open original report') : ''}</section>`;
}

if (typeof document !== 'undefined') document.addEventListener('change', event => {
  const control = event.target;
  const section = control.closest?.('.ix');
  if (!section) return;
  if (control.matches('[data-ix-order]')) {
    const list = section.querySelector('.ix-timeline');
    const direction = control.value === 'desc' ? -1 : 1;
    const events = [...list.children].sort((a, b) => direction * (Number(a.dataset.ixIndex) - Number(b.dataset.ixIndex)));
    list.append(...events);
  } else if (control.matches('[data-ix-thread]')) {
    const visible = [];
    for (const item of section.querySelectorAll('.ix-event')) {
      item.hidden = Boolean(control.value) && item.dataset.thread !== control.value;
      if (!item.hidden) visible.push(item);
    }
    if (visible.length) visible[0].querySelector('.ix-event-card').open = true;
    section.querySelector('[data-ix-events]').textContent = visible.length + (visible.length === 1 ? ' event' : ' events');
  } else if (control.matches('[data-ix-kind]')) {
    let count = 0;
    for (const item of section.querySelectorAll('[data-ix-source-kind]')) {
      item.hidden = Boolean(control.value) && control.value !== item.dataset.ixSourceKind;
      if (!item.hidden) count++;
    }
    section.querySelector('[data-ix-count]').textContent = `${count} ${count === 1 ? 'source' : 'sources'}`;
  }
});
