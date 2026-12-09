import {reviewedImage, imageCredit} from '../../../../../shared/image-credits.js';
import {escape, sourceLink, icon, picker} from './markup.js';

function materialPreview(item) {
  const image = reviewedImage(item.preview);
  const local = image ? `<figure class="credited-image"><img class="ix-material-preview" src="${escape(image.url)}" alt="${escape(item.previewAlt || image.title)}" loading="lazy"><figcaption>${imageCredit(image)}</figcaption></figure>` : '';
  const pdf = /^\/media\/[\w-]+\.pdf$/i.test(item.file) ?
    `<a class="ix-original" href="${escape(item.file)}" target="_blank" rel="noopener">Read the PDF</a>` : '';
  const video = ['Footage', 'Video'].includes(item.kind) && /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(item.url);
  return local + pdf + (video ? `<details class="ix-material-player"><summary>Play video from ${escape(item.publisher)}</summary>
    <iframe loading="lazy" src="https://www.youtube-nocookie.com/embed/${video[1]}" title="${escape(item.title)}" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></details>` : '');
}

function materialFigure(item) {
  return `<figure class="ix-material">${materialPreview(item)}<figcaption>${escape(item.title)} · ${sourceLink(item.url, item.publisher)}</figcaption></figure>`;
}

function sources(story) {
  const items = story.sources || [];
  if (!items.length) return '<p class="ix-empty">Original materials will appear here when they are available.</p>';
  const kinds = [...new Set(items.map(item => item.kind || 'Document'))];
  const select = kinds.length > 1 ? picker('data-ix-kind', 'Filter source material by type', [['', 'All types'], ...kinds.map(k => [k, k])]) : '';
  return `<div class="ix-tools"><span class="ix-count" aria-live="polite" data-ix-count>${items.length} ${items.length === 1 ? 'source' : 'sources'}</span>${select}</div>
    <ul class="ix-library">${items.map(item => {
      const kind = item.kind || 'Document';
      return `<li class="ix-source" data-ix-source-kind="${escape(kind)}"><span class="ix-source-icon">${icon(/video|footage|film/i.test(kind) ? 'video' : 'document')}</span>
        <div><span class="ix-kind">${escape(kind)}</span><h2>${escape(item.title)}</h2>
          <div class="ix-source-publisher">${escape(item.publisher)}</div><p>${escape(item.detail)}</p>
          ${materialPreview(item)} ${sourceLink(item.url, 'Open original')}</div></li>`;
    }).join('')}</ul>`;
}

export {materialFigure, sources};
