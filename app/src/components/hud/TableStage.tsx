import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { getT, showName, useT } from '../../i18n/index.ts';
import { DieFace } from '../DiceRoller.tsx';
import { GameCard } from '../GameCard.tsx';
import { RESOURCE_META } from '../resourceMeta.ts';
import { mapCardTypeToVisual } from './maneuverInfo.ts';
import type { BoughtManeuver, StealReveal } from './tableEvents.ts';

/** What the whole table sees in the middle of the screen. */
export type StageEvent =
  | {
      readonly kind: 'dice';
      readonly key: string;
      readonly playerName: string;
      readonly playerColor: string;
      /** null while the dice are still in the air (the result has not arrived yet). */
      readonly roll: { readonly die1: number; readonly die2: number; readonly total: number } | null;
    }
  | { readonly kind: 'maneuver'; readonly key: string; readonly event: BoughtManeuver }
  | { readonly kind: 'steal'; readonly key: string; readonly event: StealReveal };

/** The dice spin at least this long, so that the roll is seen to happen. */
const MIN_SPIN_MS = 650;
/** Then the result stays on screen. */
const DICE_RESULT_MS = 1150;
/** Without an answer from the server the dice give up. */
const DICE_GIVE_UP_MS = 5000;
const CARD_MS = 1900;

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function DiceStage({
  event,
  onDone,
}: {
  readonly event: Extract<StageEvent, { kind: 'dice' }>;
  readonly onDone: () => void;
}) {
  const t = useT();
  const reduced = prefersReducedMotion();
  const startedAt = useRef(Date.now());
  const [preview, setPreview] = useState<readonly [number, number]>([3, 4]);
  const [landed, setLanded] = useState(false);

  // Spinning faces while in the air
  useEffect(() => {
    if (landed || reduced) return;
    const interval = window.setInterval(
      () => setPreview([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]),
      80,
    );
    return () => window.clearInterval(interval);
  }, [landed, reduced]);

  // Land once the result is here and the dice have spun long enough
  useEffect(() => {
    if (landed) return;
    if (!event.roll) {
      const giveUp = window.setTimeout(onDone, DICE_GIVE_UP_MS);
      return () => window.clearTimeout(giveUp);
    }
    const wait = reduced ? 0 : Math.max(0, MIN_SPIN_MS - (Date.now() - startedAt.current));
    const timer = window.setTimeout(() => setLanded(true), wait);
    return () => window.clearTimeout(timer);
  }, [event.roll, landed, onDone, reduced]);

  useEffect(() => {
    if (!landed) return;
    const timer = window.setTimeout(onDone, DICE_RESULT_MS);
    return () => window.clearTimeout(timer);
  }, [landed, onDone]);

  const roll = landed ? event.roll : null;
  const tone = roll?.total === 7 ? 'amber' : roll?.total === 6 || roll?.total === 8 ? 'red' : 'neutral';
  const name = showName(event.playerName);
  return (
    <button
      type="button"
      className={`stage-card stage-dice tone-${tone} ${landed ? 'is-landed' : 'is-rolling'}`}
      onClick={onDone}
      aria-label={t.stage.close}
    >
      <span className="stage-dice-pair">
        <DieFace key={`a${landed}`} value={roll?.die1 ?? preview[0]} motion={landed ? 'landing' : 'rolling'} accent={tone} />
        <DieFace key={`b${landed}`} value={roll?.die2 ?? preview[1]} motion={landed ? 'landing' : 'rolling'} accent={tone} />
      </span>
      <span className="stage-caption" role="status">
        {roll ? (
          <>
            <strong className="stage-total">{roll.total}</strong>
            <span>{t.stage.rolled(name)}</span>
            {roll.total === 7 && <small>{t.stage.seven}</small>}
          </>
        ) : (
          <span>{t.stage.rolls(name)}</span>
        )}
      </span>
    </button>
  );
}

function CardStage({
  event,
  onDone,
}: {
  readonly event: Exclude<StageEvent, { kind: 'dice' }>;
  readonly onDone: () => void;
}) {
  const t = useT();
  const [isFlipped, setIsFlipped] = useState(prefersReducedMotion());
  useEffect(() => {
    const flip = window.setTimeout(() => setIsFlipped(true), 260);
    const end = window.setTimeout(onDone, CARD_MS);
    return () => {
      window.clearTimeout(flip);
      window.clearTimeout(end);
    };
  }, [onDone]);

  if (event.kind === 'maneuver') {
    const { cardType, playerName } = event.event;
    const kind = cardType ? mapCardTypeToVisual(cardType) : 'corsair';
    return (
      <button type="button" className={`stage-card stage-maneuver ${cardType === 'knight' ? 'is-knight' : ''}`} onClick={onDone} aria-label={t.stage.close}>
        <span className="stage-card-face" inert>
          <GameCard variant="maneuver" maneuverKind={kind} flipped={cardType !== null && isFlipped} size="lg" />
        </span>
        <span className="stage-caption" role="status">
          {cardType ? (
            <>
              <span>{t.stage.youBought}</span>
              <strong>{getT().gameCard[kind]}</strong>
              <small>{t.cardsPanel.help[cardType]}</small>
            </>
          ) : (
            <strong>{t.stage.bought(showName(playerName))}</strong>
          )}
        </span>
      </button>
    );
  }

  const { role, resource, otherName } = event.event;
  const label = RESOURCE_META[resource].label;
  return (
    <button type="button" className={`stage-card stage-steal is-${role}`} onClick={onDone} aria-label={t.stage.close}>
      <span className="stage-card-face" inert>
        <GameCard variant="resource" resource={resource} size="lg" />
      </span>
      <span className="stage-caption" role="status">
        <strong>
          {role === 'thief' ? t.stage.youStole(label, showName(otherName)) : t.stage.stoleFromYou(showName(otherName), label)}
        </strong>
      </span>
    </button>
  );
}

/**
 * A big moment in the middle of the board: the dice of whoever rolls, a maneuver card just
 * bought, a card stolen. Only the card itself takes taps (to close it); the rest of the
 * screen stays usable. Render with `key={event.key}`.
 */
export function TableStage({ event, onDone }: { readonly event: StageEvent; readonly onDone: () => void }) {
  const color =
    event.kind === 'dice'
      ? event.playerColor
      : event.kind === 'maneuver'
        ? event.event.playerColor
        : event.event.otherColor;
  return createPortal(
    <div className={`table-stage is-${event.kind}`} style={{ '--chip-color': color } as CSSProperties}>
      {event.kind === 'dice' ? <DiceStage event={event} onDone={onDone} /> : <CardStage event={event} onDone={onDone} />}
    </div>,
    document.body,
  );
}
