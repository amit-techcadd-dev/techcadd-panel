// How the panel is shown to one person, kept in their browser (cookies, so the server draws the right theme at once):
// light / dark / the computer's setting, the language of the panel's own words, and the currency amounts are shown in.
// Display only: data is entered and stored as before (amounts always in rupees).

export const THEME_COOKIE = 'ui_theme', LANG_COOKIE = 'ui_lang', CURRENCY_COOKIE = 'ui_cur'
export type Theme = 'light' | 'dark' | 'system'
export const LANGS = [
  { key: 'en', label: 'English', native: 'English' },
  { key: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { key: 'pa', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
] as const
export type Lang = (typeof LANGS)[number]['key']
export const CURRENCIES = [
  { key: 'INR', label: 'Indian rupee', symbol: '₹' },
  { key: 'USD', label: 'US dollar', symbol: '$' },
  { key: 'EUR', label: 'Euro', symbol: '€' },
  { key: 'GBP', label: 'British pound', symbol: '£' },
  { key: 'AED', label: 'UAE dirham', symbol: 'AED' },
  { key: 'CAD', label: 'Canadian dollar', symbol: 'C$' },
  { key: 'AUD', label: 'Australian dollar', symbol: 'A$' },
] as const
export type Currency = (typeof CURRENCIES)[number]['key']

export const asTheme = (v: string | undefined): Theme => (v === 'dark' || v === 'system' ? v : 'light')
export const asLang = (v: string | undefined): Lang => (LANGS.some((l) => l.key === v) ? (v as Lang) : 'en')
export const asCurrency = (v: string | undefined): Currency => (CURRENCIES.some((c) => c.key === v) ? (v as Currency) : 'INR')
export type Display = { theme: Theme; lang: Lang; currency: Currency }
