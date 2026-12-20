/**
 * Asymmetric Captain definitions and passive abilities.
 * Pure TypeScript with zero UI or DOM dependencies.
 */

export type CaptainId = 'cartographer' | 'merchant' | 'forger' | 'lookout' | 'shipowner' | 'astronomer';

export interface CaptainDef {
  readonly id: CaptainId;
  readonly name: string;
  readonly title: string;
  readonly shortBadge: string;
  readonly description: string;
  readonly accentColor: string;
}

/** El Mercader: his rate with the bank, and how many trades of each turn get it; the rest go at the usual 4:1. */
export const MERCHANT_BANK_RATIO = 3;
export const MERCHANT_DEALS_PER_TURN = 1;

/** Open to everyone from the first match; they also cover the default seats. */
export const STARTER_CAPTAINS = [
  'cartographer',
  'merchant',
  'forger',
  'lookout',
] as const satisfies readonly CaptainId[];

/** Starters first: default seats and bots take captains from the front of the list. */
export const CAPTAIN_ORDER: readonly CaptainId[] = [
  ...STARTER_CAPTAINS,
  'shipowner',
  'astronomer',
];

export const CAPTAINS: Readonly<Record<CaptainId, CaptainDef>> = {
  cartographer: {
    id: 'cartographer',
    name: 'La Cartógrafa',
    title: 'Maestra de Rutas',
    shortBadge: '1ª Ruta -1',
    description:
      'Tu primera Ruta Marítima en fase de acción cuesta 1 recurso menos (elige Teca o Piedra Volcánica).',
    accentColor: '#38bdf8',
  },
  merchant: {
    id: 'merchant',
    name: 'El Mercader',
    title: 'Señor de Flotas',
    shortBadge: `Banca ${MERCHANT_BANK_RATIO}:1 ×${MERCHANT_DEALS_PER_TURN}`,
    description:
      MERCHANT_DEALS_PER_TURN === 1
        ? `Una vez por turno, un cambio con la banca te sale a ${MERCHANT_BANK_RATIO}:1. Los demás cambios, a 4:1 como para todos.`
        : `En cada turno, ${MERCHANT_DEALS_PER_TURN} cambios con la banca te salen a ${MERCHANT_BANK_RATIO}:1. Los demás, a 4:1 como para todos.`,
    accentColor: '#fbbf24',
  },
  forger: {
    id: 'forger',
    name: 'El Forjador',
    title: 'Maestro de Obsidiana',
    shortBadge: 'Ciudadela -1 Obs.',
    description:
      'Una vez por partida, mejorar una Aldea a Ciudadela cuesta 1 de Obsidiana menos.',
    accentColor: '#c4b5fd',
  },
  lookout: {
    id: 'lookout',
    name: 'El Vigía',
    title: 'Ojo del Corsario',
    shortBadge: 'Robo dirigido',
    description:
      'Al mover el Corsario (por 7 o carta de Vigía), eliges qué recurso específico robar al rival.',
    accentColor: '#fb7185',
  },
  shipowner: {
    id: 'shipowner',
    name: 'La Armadora',
    title: 'Dueña de los Puertos',
    shortBadge: 'Puerto 2:1',
    description:
      'Con una aldea o ciudadela en cualquier puerto comercial, una vez por turno cambias cualquier recurso a 2:1.',
    accentColor: '#2dd4bf',
  },
  astronomer: {
    id: 'astronomer',
    name: 'El Astrónomo',
    title: 'Lector de Estrellas',
    shortBadge: 'Carta inmediata',
    description:
      'Puedes jugar una Carta de Maniobra en el mismo turno en que la compras.',
    accentColor: '#a5b4fc',
  },
};

export function getCaptainDef(id: CaptainId): CaptainDef {
  return CAPTAINS[id];
}
