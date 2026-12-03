// Source language describes the original reporting, including the spoken audio for video.
export function isEnglish(language) {
  return typeof language === 'string' && /^(?:en|eng)(?:[-_][a-z0-9]{1,8})*$/i.test(language.trim());
}

export function requireEnglish(language) {
  if (!isEnglish(language)) {
    throw Object.assign(new Error('Khabar accepts English-language sources only. Use language en.'), { status: 400 });
  }
  return 'en';
}
