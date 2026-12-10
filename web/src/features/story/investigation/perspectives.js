import {escape} from './markup.js';
import {perspectiveGroups} from '../../../../../shared/investigation-content.js';
import {reportStar} from './report-star.js';

export function perspectives(story) {
  const groups = perspectiveGroups(story.perspectives);
  if (!groups.length) return '<p class="ix-empty">Additional reporting angles will appear here as coverage grows.</p>';
  return `<div class="sky-tools"><span>${groups.length} reporting angle${groups.length===1?'':'s'}</span><button type="button" data-switch aria-pressed="false">List view</button></div>
  <section class="sky" aria-label="Map of reporting angles">${groups.map(({label,entries})=>`<section class="branch"><canvas aria-hidden="true"></canvas><svg aria-hidden="true"></svg><h2>${escape(label)}</h2>
  ${entries.map((entry,j)=>reportStar(story,entry,j===0)).join('')}${entries.length>4?`<button class="more-stars">Show ${entries.length-4} more reports</button>`:''}</section>`).join('')}</section>`;
}
