// Key each editorial review to the exact asset. A reporting URL or a scraper's
// suggested credit alone cannot establish the rights to the picture on a page.
const by2 = {terms: 'CC BY 2.0', termsUrl: 'https://creativecommons.org/licenses/by/2.0/'};
const nasa = {terms: 'NASA media guidelines', termsUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/'};
const reviewed = new Map(Object.entries({
  '/media/chandrayaan-three-modules.jpg': {
    title: 'Chandrayaan-3 propulsion module update', credit: 'Indian Space Research Organisation',
    source: 'https://www.isro.gov.in/Ch3_Propulsion_Module_moved_from_Lunar_orbit_to_Earth_orbit.html',
    terms: 'ISRO copyright policy', termsUrl: 'https://www.isro.gov.in/Copyright_Policy.html'
  },
  '/media/noida-allahabad-high-court.jpg': {
    title: 'Allahabad High Court', credit: 'Vroomtrapit', source: 'https://commons.wikimedia.org/wiki/File:Allahabad_high_court.jpg',
    terms: 'CC0 1.0', termsUrl: 'https://creativecommons.org/publicdomain/zero/1.0/'
  },
  '/media/noida-wage-rates.png': {
    title: 'Noida minimum wages', credit: 'Khabar graphic', sourceLabel: 'Uttar Pradesh Labour Department order',
    source: 'https://www.iiaonline.in/RevisedMinimumWageBasicrate_wef01042026.pdf'
  },
  'https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/Smog_in_the_skies_of_Delhi%2C_India.jpg/1280px-Smog_in_the_skies_of_Delhi%2C_India.jpg': {
    title: 'Smog in the skies of Delhi, India', credit: 'wili hybrid',
    source: 'https://commons.wikimedia.org/wiki/File:Smog_in_the_skies_of_Delhi,_India.jpg', ...by2
  },
  'https://pt.globalvoices.org/wp-content/uploads/2026/05/School_7175864900.webp': {
    title: 'School', credit: 'Rahul Ingle / SuSanA Secretariat',
    source: 'https://commons.wikimedia.org/wiki/File:School_(7175864900).jpg', ...by2
  },
  '/media/rohingya-icj-judgment.jpg': {
    title: 'The Peace Palace seen from its garden', credit: 'Roman Boed (*rb-photo*)', change: 'Cropped',
    source: 'https://www.flickr.com/photos/romanboed/10073125893/', ...by2
  },
  '/media/delhi-air.jpg': {
    title: 'Smoky Skies Over the Indo-Gangetic Plain', credit: 'Michala Garrison / NASA Earth Observatory, Suomi NPP VIIRS',
    source: 'https://science.nasa.gov/earth/earth-observatory/smoky-skies-over-the-indo-gangetic-plain-153540/', ...nasa
  },
  '/media/manhattan-toll.jpg': {
    title: 'New York City', credit: 'USGS EROS Data Center Satellite Systems Branch / NASA Earth Observatory',
    source: 'https://science.nasa.gov/earth/earth-observatory/new-york-city-10184/', ...nasa
  },
  '/media/reef-recovery.jpg': {
    title: 'Great Barrier Reef', credit: 'NASA Goddard Landsat Team, data from Australian ground receiving stations',
    source: 'https://science.nasa.gov/earth/earth-observatory/great-barrier-reef-3270/', ...nasa
  }
}));

export function reviewedImage(candidate) {
  const url = typeof candidate === 'string' ? candidate : candidate?.url;
  const record = reviewed.get(url);
  return record ? {url, ...record} : null;
}

// Only static, reviewed fields are rendered here.
export function imageCredit(image) {
  if (!image) return '';
  const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const source = link(image.source, image.sourceLabel || image.title);
  const terms = image.termsUrl && link(image.termsUrl, image.terms);
  return [image.credit, source, terms, image.change].filter(Boolean).join(' · ');
}
