import {escape, sourceLink} from './markup.js';

export function factChecks(story) {
  const checks = story.assessments ?? [];
  if (!checks.length) {
    const message=story.editorial ? 'The local editor found no checkable claim in the passages it reviewed.' :
      story.editorialStatus==='metadata_only' ? 'Checks need article text or a transcript cleared for excerpts.' :
      story.editorialStatus==='pending' ? 'The source text is available for the next local editor run.' :
      'Khabar has not published a fact check for this story yet.';
    return '<p class="ix-empty">'+message+'</p>';
  }
  const citations = new Map((story.citations ?? []).map(c => [c.id, c]));
  const verdicts = {
    supported: 'Supported by the evidence', contradicted: 'Contradicted by the evidence',
    mixed: 'Mixed evidence', no_independent_evidence: 'No independent evidence found in the search',
    unconfirmed: 'Unconfirmed in the available source collection', incomplete: 'Evidence search incomplete'
  };
  function citation(id, label) {
    const item = citations.get(id);
    if (!item) return '';
    const page=Number.isInteger(item.locator?.page)?item.locator.page:null;
    const href=page?item.url.split('#')[0]+'#page='+page:item.url;
    return `<blockquote><p>${escape(item.quote)}</p><footer>${sourceLink(href, label + ' · ' + item.origin + (page?' · page '+page:''))}</footer></blockquote>`;
  }
  const provenance=story.editorial?.automated ? '<p class="ix-hint">Automated assessment · '+escape(story.editorial.model)+'</p>' : '';
  return provenance+checks.map(a => `<section class="ix-card-body"><h2>${escape(a.claim)}</h2><p>${escape(verdicts[a.verdict] ?? a.verdict)}</p>
    ${citation(a.claimCitation, 'Original claim')}${[...new Set(a.evidence ?? [])].filter(id => id !== a.claimCitation).map(id => citation(id, 'Evidence')).join('')}</section>`).join('');
}
