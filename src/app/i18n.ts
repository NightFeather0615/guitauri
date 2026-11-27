/** The words of the interface, in the language the player chose. */
import { signal } from "@preact/signals";
import { en, type Messages } from "./locales/en";
import { zhTW } from "./locales/zh-TW";

export type Locale = "en" | "zh-TW";

/** What the player set: a language, or whatever the system uses. */
export type Language = Locale | "auto";

export type MessageKey = keyof Messages;

/** What is filled into the braces of a message. */
export type Params = Record<string, string | number>;

/**
 * A message that is put into words only where it is shown, so that what
 * lies behind the screens need not know the language.
 */
export interface Message {
  key: MessageKey;
  params?: Params;
}

const CATALOGUES: Record<Locale, Messages> = { en, "zh-TW": zhTW };

/** The languages on offer, each with its name in that language. */
export const LOCALES: { locale: Locale; name: string }[] = (Object.keys(CATALOGUES) as Locale[]).map(
  (locale) => ({ locale, name: CATALOGUES[locale]["language.name"] }),
);

/** The language to use for a setting, given the languages the system prefers. */
export function resolveLocale(language: Language, preferred: readonly string[]): Locale {
  if (language !== "auto") {
    return language;
  }
  for (const tag of preferred) {
    if (tag.toLowerCase().startsWith("zh")) {
      return "zh-TW";
    }
    if (tag.toLowerCase().startsWith("en")) {
      return "en";
    }
  }
  return "en";
}

/** The language the interface is shown in. */
export const locale = signal<Locale>("en");

function fill(text: string, params: Params): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/** A message in a given language. */
export function translate(to: Locale, key: MessageKey, params: Params = {}): string {
  return fill(CATALOGUES[to][key], params);
}

/**
 * A message in the language of the interface. Read while a screen is drawn,
 * it has the screen drawn again when the language changes.
 */
export function t(key: MessageKey, params: Params = {}): string {
  return translate(locale.value, key, params);
}

/** Puts a {@link Message} into words. */
export function say(message: Message): string {
  return t(message.key, message.params);
}
