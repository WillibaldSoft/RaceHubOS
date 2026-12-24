import { useTranslation } from 'react-i18next'
import i18n from '@/i18n/index'
import de from '@addon/source/packages/frontend/src/i18n/locales/de/raceScreens.json'
import { extensionTranslator } from '@addon/source/packages/frontend/src/i18n/extensionMessages.mjs'

// Stable source messages also cover backend diagnostics and existing layout labels.
export function useExtensions() {
  useTranslation('raceScreens')
}
export function locale() {
  return i18n.resolvedLanguage || 'de'
}
export const tx = extensionTranslator(de, (text, values) =>
  i18n.t(text, {
    ns: 'raceScreens',
    keySeparator: false,
    nsSeparator: false,
    defaultValue: text,
    ...values,
  })
)
export const translateMessage = tx
