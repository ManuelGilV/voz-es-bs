import type { Direction } from './types';

export type { Direction } from './types';

export type PhrasePair = {
  es: string;
  bs: string;
};

// Small, exact-match phrase list for the Expo Go prototype.
// Ask a native Bosnian speaker to review these before expanding the list.
export const phrasePairs: PhrasePair[] = [
  { es: 'Hola', bs: 'Zdravo' },
  { es: 'Buenos días', bs: 'Dobro jutro' },
  { es: 'Buenas tardes', bs: 'Dobar dan' },
  { es: 'Buenas noches', bs: 'Laku noć' },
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

/** Returns a saved phrase translation, or null when the phrase is unknown. */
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
