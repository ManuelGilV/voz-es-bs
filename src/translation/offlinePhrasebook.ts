import type { Direction } from './types';

export type { Direction } from './types';

export type PhrasePair = {
  es: string;
  bs: string;
};

// Exact overrides for a few common phrases. Other text always falls through
// to the free-text SMaLL-100 translator.
export const phrasePairs: PhrasePair[] = [
  { es: 'Hola', bs: 'Zdravo' },
  { es: 'Buenos días', bs: 'Dobro jutro' },
  { es: 'Buenas tardes', bs: 'Dobar dan' },
  // "Buenas noches" is ambiguous without context: greeting vs. farewell.
  { es: '¿Cómo estás?', bs: 'Kako si?' },
  { es: 'Me llamo Ana', bs: 'Zovem se Ana' },
  { es: 'Gracias', bs: 'Hvala' },
  { es: 'Por favor', bs: 'Molim' },
  { es: 'No entiendo', bs: 'Ne razumijem' },
  { es: '¿Hablas español?', bs: 'Govoriš li španski?' },
  { es: 'Necesito ayuda', bs: 'Treba mi pomoć' },
  { es: '¿Dónde está el baño?', bs: 'Gdje je toalet?' },
  { es: '¿Cuánto cuesta?', bs: 'Koliko košta?' },
  { es: 'Quiero agua', bs: 'Želim vodu' },
];

function normalizeForLookup(value: string): string {
  return value
    .normalize('NFC')
    .trim()
    .toLocaleLowerCase()
    .replace(/[¿?¡!,.;:]/g, '')
    .replace(/\s+/g, ' ');
}

/** Returns a curated exact phrase, or null when the text needs free translation. */
export function findPhraseTranslation(
  input: string,
  direction: Direction,
): string | null {
  const normalizedInput = normalizeForLookup(input);
  const match = phrasePairs.find((pair) =>
    normalizeForLookup(direction === 'es-bs' ? pair.es : pair.bs) === normalizedInput,
  );

  if (!match) return null;
  return direction === 'es-bs' ? match.bs : match.es;
}

/**
 * Translates a short comma-separated list only when every segment is a known
 * phrase. This preserves greeting lists without splitting ordinary clauses.
 */
export function findPhraseListTranslation(
  input: string,
  direction: Direction,
): string | null {
  const segments = input.split(/,\s*/u).map((segment) => segment.trim());
  if (segments.length < 2 || segments.length > 4 || segments.some((segment) => !segment)) {
    return null;
  }

  const translations = segments.map((segment) => findPhraseTranslation(segment, direction));
  if (translations.some((translation) => translation === null)) return null;

  return translations
    .map((translation, index) => {
      const cleanTranslation = translation as string;
      const sourceStartsUppercase = /^\p{Lu}/u.test(segments[index]);
      return index > 0 && !sourceStartsUppercase
        ? cleanTranslation.replace(/^\p{Lu}/u, (letter) => letter.toLowerCase())
        : cleanTranslation;
    })
    .join(', ');
}

/** Returns an exact phrase/list override without changing arbitrary sentences. */
export function findKnownPhraseTranslation(
  input: string,
  direction: Direction,
): string | null {
  return findPhraseTranslation(input, direction) ?? findPhraseListTranslation(input, direction);
}
