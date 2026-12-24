import { useTranslation } from 'react-i18next'

export function useCatalogAddonTranslation(language = 'auto') {
  const { t, i18n } = useTranslation('catalogAddon')
  const locale = language === 'auto' ? i18n.resolvedLanguage : language
  return { locale, t: (key, options) => t(key, { ...options, lng: locale }) }
}
