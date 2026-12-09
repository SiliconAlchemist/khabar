

const paths = {
  check: '<path d="M5 3h12l3 3v15H5zM8 12l3 3 6-7"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5v5.7l3.5 2"/>',
  branches: '<circle cx="5.5" cy="12" r="2.5"/><circle cx="18" cy="5.5" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8 11 7.7-4.3M8 13l7.7 4.3"/>',
  folder: '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  document: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4M9 12h6M9 16h6"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  link: '<path d="M13.5 4H20v6.5M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>'
};

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
const icon = name => `<svg class="ix-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const storyLink = (story, view) => `#story/${encodeURIComponent(story.id)}/${view}`;

function sourceLink(value, label) {
  if (typeof value==='string' && /^#story\/[a-z0-9-]+\/post$/.test(value)) return `<a class="ix-original" href="${escape(value)}">${escape(label)}</a>`;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return `<a class="ix-original" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ${icon('link')}</a>`;
  } catch {
    return '';
  }
}

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function displayDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) return escape(value);
  return `<time datetime="${escape(date.toISOString().slice(0, 10))}">${escape(dateFormat.format(date))}</time>`;
}

function picker(attribute, label, options) {
  return `<label class="ix-picker"><span class="ix-sr">${escape(label)}</span><select ${attribute}>${options.map(([value, text]) =>
    `<option value="${escape(value)}">${escape(text)}</option>`).join('')}</select>${icon('chevron')}</label>`;
}

export {escape, icon, storyLink, sourceLink, displayDate, picker};
