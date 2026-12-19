import english from './messages-en.json'
const loaders = {
  de: () => import('./messages-de.json'),
  fr: () => import('./messages-fr.json'),
}
export async function registerLanguages(i18n) {
  const installed = new Set()
  function register(lang, messages) {
    for (const [ns, data] of Object.entries(messages)) i18n.addResourceBundle(lang, ns, data, true, true)
    installed.add(lang)
  }
  register('en', english)
  async function load(language) {
    const lang = language?.split('-')[0]
    if (!installed.has(lang) && Object.hasOwn(loaders, lang)) register(lang, (await loaders[lang]()).default)
  }
  const change = i18n.changeLanguage.bind(i18n)
  i18n.changeLanguage = async (lang, callback) => {
    await load(lang)
    return change(lang, callback)
  }
  await load(i18n.language)
}
