// Announcements are spoken in the interface language, English for any other
const SPEECH_LOCALES = { fr: "fr-FR", en: "en-US", de: "de-DE" };

/** Speech synthesis locale for an interface language. */
export function speechLocale(language) {
  return SPEECH_LOCALES[language] ?? SPEECH_LOCALES.en;
}

/** Copy each selectable URI once, avoiding repeated platform getters while sorting. */
export function voicesByLanguage(language) {
  const unique = new Map();
  for (const voice of globalThis.speechSynthesis?.getVoices() || []) {
    const voiceURI = voice.voiceURI;
    if (!voiceURI || unique.has(voiceURI)) continue;
    const { name, lang } = voice;
    unique.set(voiceURI, {
      voiceURI,
      name,
      lang,
      search: (name + " " + lang).toLowerCase(),
    });
  }
  const other = (v) => (v.lang.startsWith(language) ? 0 : 1);
  const compare = new Intl.Collator(language).compare;
  return [...unique.values()].sort(
    (a, b) =>
      other(a) - other(b) || compare(a.lang, b.lang) || compare(a.name, b.name),
  );
}
