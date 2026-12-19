import i18n from '@base'
export * from '@base'
import { registerLanguages } from '@addon/source/locales.js'
await registerLanguages(i18n)
export default i18n
