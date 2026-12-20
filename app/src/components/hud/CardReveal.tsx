import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GameCard } from '../GameCard.tsx';
import type { ManeuverKind } from '../GameCard.tsx';
import type { PlayedCard, RevealedCardType } from './playedCard.ts';
import { getT, useT } from '../../i18n/index.ts';
import { localizeMessage } from '../../i18n/messages.ts';

const REVEAL_MS = 1900;

const FACES: Readonly<Record<RevealedCardType, { readonly kind: ManeuverKind; readonly name: string }>> = {
  knight: { kind: 'corsair', get name() { return getT().cards.lookout; } },
  monopoly: { kind: 'monopoly', get name() { return getT().cards.monopoly; } },
  year_of_plenty: { kind: 'chart', get name() { return getT().cards.plenty; } },
  living_tide: { kind: 'springtide', get name() { return getT().cards.springtide; } },
  obsidian_vein: { kind: 'vein', get name() { return getT().cards.vein; } },
};

/** A played card turns over in front of everyone. Render with `key={card.id}`. */
export function CardReveal({ card, onDone }: { readonly card: PlayedCard; readonly onDone: () => void }) {
  const t = useT();
  const [isFlipped, setIsFlipped] = useState(false);
  useEffect(() => {
    const flip = window.setTimeout(() => setIsFlipped(true), 220);
    const end = window.setTimeout(onDone, REVEAL_MS);
    return () => {
      window.clearTimeout(flip);
      window.clearTimeout(end);
    };
  }, [onDone]);

  const face = FACES[card.type];
  return createPortal(
    <div className={`card-reveal is-${card.type === 'knight' ? 'knight' : 'card'}`} style={{ '--chip-color': card.playerColor } as React.CSSProperties}>
      <div className="card-reveal-card" inert>
        <GameCard variant="maneuver" maneuverKind={face.kind} flipped={isFlipped} size="lg" />
      </div>
      <div className="card-reveal-caption" role="status">
        <strong>
          {t.cards.plays(card.playerName, face.name)}
        </strong>
        {card.detail && <small>{localizeMessage(card.detail)}</small>}
      </div>
    </div>,
    document.body,
  );
}
