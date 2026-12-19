/**
 * Engraved-style line icons (no emoji): 24×24, stroke = currentColor.
 */

export type GameIconName =
  | 'dice'
  | 'road'
  | 'ship'
  | 'port'
  | 'citadel'
  | 'corsair'
  | 'trade'
  | 'card'
  | 'trophy'
  | 'shield'
  | 'scroll'
  | 'discard'
  | 'anchor'
  | 'compass'
  | 'hand'
  | 'hourglass'
  | 'spark'
  | 'close'
  | 'check'
  | 'back'
  | 'book'
  | 'helm'
  | 'lantern'
  | 'sound'
  | 'muted'
  | 'lock'
  | 'pips'
  | 'speech'
  | 'share'
  | 'market'
  | 'fortress'
  | 'shipyard'
  | 'smugglers'
  | 'waves'
  | 'wind'
  | 'volcano'
  | 'token'
  | 'sun'
  | 'moon';

const PATHS: Readonly<Record<GameIconName, string>> = {
  dice: 'M5 4h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M7.5 8.5h.01 M12.5 13.5h.01 M10 11h.01 M17 8.5l3 1.2a1.6 1.6 0 0 1 .9 2l-2.6 6.6',
  road: 'M4 20 9 4 M15 4l5 16 M12 6v2 M12 11v2 M12 16v2',
  ship: 'M3 15h18l-3 5H6Z M11 15V3l7 9h-7 M8.500 6 5 12h3.500',
  port: 'M3 11.5 12 4l9 7.5 M5.5 10v9.5h13V10 M10 19.5v-5h4v5',
  citadel: 'M4 20V9l2-1 2 1v3h3V7l2-1 2 1v5h3V9l2-1 2 1v11Z M10.5 20v-4a1.5 1.5 0 0 1 3 0v4',
  corsair: 'M3 16c2 3 16 3 18 0l-3-1H6Z M12 15V3 M12 4c4 1 6 4 6 8h-6 M12 6c-3 1-5 3-5 6h5',
  trade: 'M4 8h13l-3-3 M20 16H7l3 3',
  card: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M9 8h6 M9 12h6 M9 16h3',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0Z M8 6H5a3 3 0 0 0 3 4 M16 6h3a3 3 0 0 1-3 4 M12 13v4 M8.5 20h7l-1-3h-5Z',
  shield: 'M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z M12 7v10 M8.5 11h7',
  scroll: 'M7 4h11v13a3 3 0 0 1-3 3H6 M7 4a2 2 0 0 0-2 2v2h4 M6 20a3 3 0 0 1-3-3h9a3 3 0 0 0 3 3 M10 9h5 M10 13h5',
  discard: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13 M10.5 11v5 M13.5 11v5',
  anchor: 'M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z M12 7v14 M8 11h8 M4 14c0 4 3.5 7 8 7s8-3 8-7 M4 14l2 1 M20 14l-2 1',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M15.5 8.5l-2 5-5 2 2-5Z',
  hand: 'M7 11V6a1.5 1.5 0 0 1 3 0v4 M10 10V4.5a1.5 1.5 0 0 1 3 0V10 M13 10V5.5a1.5 1.5 0 0 1 3 0V12 M16 9.5a1.5 1.5 0 0 1 3 0V14c0 4-3 7-7 7s-6-2-7.5-5L3 13a1.5 1.5 0 0 1 2.4-1.8L7 13',
  hourglass: 'M6 3h12 M6 21h12 M7 3c0 5 5 6 5 9s-5 4-5 9 M17 3c0 5-5 6-5 9s5 4 5 9',
  spark: 'M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5 18 18 M6 18l2.5-2.5 M15.5 8.5 18 6',
  close: 'M6 6l12 12 M18 6 6 18',
  check: 'M4.5 12.5 10 18 19.5 6.5',
  back: 'M14.5 5 8 12l6.5 7',
  book: 'M12 6.5C9.5 4.8 6.5 4.5 3.5 5v13.5c3-.5 6-.2 8.5 1.5 2.5-1.7 5.5-2 8.5-1.5V5c-3-.5-6-.2-8.5 1.5Z M12 6.5V20',
  helm: 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z M12 2.5v8 M12 13.5v8 M2.5 12h8 M13.5 12h8 M5.3 5.3l5.6 5.6 M13.1 13.1l5.6 5.6 M18.7 5.3l-5.6 5.6 M10.9 13.1l-5.6 5.6',
  lantern: 'M9 6a3 3 0 0 1 6 0 M8 6h8l1.5 3v8L16 20H8l-1.5-3V9Z M6.5 9h11 M6.5 17h11 M12 11.5c1.6 1.6 1.6 3.4 0 4-1.6-.6-1.6-2.4 0-4Z',
  sound: 'M11 5 6 9H2v6h4l5 4Z M15.5 8.5a5 5 0 0 1 0 7 M19 5a10 10 0 0 1 0 14',
  lock: 'M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3 M12 14.500v2.500',
  pips: 'M12 3l7.800 4.500v9L12 21l-7.800-4.500v-9Z M9 10h.01 M15 10h.01 M12 12.500h.01 M9 15h.01 M15 15h.01',
  speech: 'M4 5h16v11H11l-4.500 4v-4H4Z M8 9h8 M8 12h5',
  share: 'M12 15V3.500 M8 7l4-4 4 4 M6 11H4.500v9.500h15V11H18',
  market: 'M4 10 5.500 4h13L20 10 M4 10a2.700 2.700 0 0 0 5.300 0 2.700 2.700 0 0 0 5.400 0 2.700 2.700 0 0 0 5.300 0 M5.500 13v7h13v-7 M10 20v-4.500h4V20',
  fortress: 'M3 20V6h2v2h2V6h2v5h6V6h2v2h2V6h2v14Z M12 13.500l-2 1v2q0 1.500 2 2.500 2-1 2-2.500v-2Z',
  shipyard: 'M3 14h15l-2.500 5.500h-9Z M20 20V3L9 6 M20 8l-5-3.500 M9.500 6v5',
  smugglers: 'M3 20c0-8 4-13.500 9-13.500S21 12 21 20 M8.500 20v-4.500a3.500 3.500 0 0 1 7 0V20 M9 17h6 M12 6.500V3 M12 3l2.500 1.500L12 6',
  waves: 'M3 8c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0 M3 13c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0 M3 18c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0',
  wind: 'M3 9h11a2.700 2.700 0 1 0-2.500-3.700 M3 13h15.500a2.500 2.500 0 1 1-2.300 3.500 M3 17h8a2.100 2.100 0 1 1-2 2.800',
  volcano: 'M3 20 9 10h6l6 10Z M9 10l2 3 1.500-1.500L15 14V10 M12 7V3 M8.500 7 7 4.500 M15.500 7 17 4.500',
  token: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M7 13.500c1.300-1.500 2.500-1.500 3.700 0s2.500 1.500 3.700 0 1.800-1.300 2.600-.600 M8 9.500c1.200-1.300 2.200-1.300 3.300 0s2.500 1.300 4.200 0',
  sun: 'M12 16.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9Z M12 2.500v2 M12 19.500v2 M2.500 12h2 M19.500 12h2 M5.300 5.300l1.400 1.400 M17.300 17.300l1.400 1.400 M5.300 18.700l1.400-1.400 M17.300 6.700l1.400-1.400',
  moon: 'M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500Z M17 3.500v4 M15 5.500h4',
  muted: 'M11 5 6 9H2v6h4l5 4Z M22 9l-6 6 M16 9l6 6',
};

export function GameIcon({
  name,
  size = 16,
  className,
}: {
  readonly name: GameIconName;
  readonly size?: number;
  readonly className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Picks an icon for a log line from its wording (engine logs are Spanish prose). */
export function getLogIcon(message: string): GameIconName {
  const m = message.toLowerCase();
  if (m.startsWith('tiró')) return 'dice';
  if (m.startsWith('cambia la marea')) return 'waves';
  if (m.includes('lonja')) return 'market';
  if (m.includes('fortaleza')) return 'fortress';
  if (m.includes('astillero')) return 'shipyard';
  if (m.includes('guarida') || m.includes('contrabando')) return 'smugglers';
  if (m.includes('niebla')) return 'compass';
  if (m.includes('descart')) return 'discard';
  if (m.includes('robó') || m.includes('corsario') || m.includes('vigía')) return 'corsair';
  if (m.includes('navío')) return 'ship';
  if (m.includes('islote')) return 'hand';
  if (m.includes('reclama') || m.includes('título') || m.includes('gana la partida')) return 'trophy';
  if (m.includes('ciudadela')) return 'citadel';
  if (m.includes('aldea')) return 'port';
  if (m.includes('ruta')) return 'road';
  if (m.startsWith('cedió') || m.includes('intercamb') || m.includes('canje') || m.includes('oferta') || m.includes('contraofert')) return 'trade';
  if (m.includes('maniobra') || m.includes('jugó')) return 'card';
  if (m.includes('terminó su turno')) return 'hourglass';
  return 'scroll';
}
