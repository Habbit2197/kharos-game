import { useState } from 'react';
import { LARGEST_ARMY_MIN_KNIGHTS, MANEUVER_COST } from '../../core/gameEngine.ts';
import type { GameState, ManeuverCard, PlayerState, ResourceType } from '../../core/types.ts';
import { showName, useT } from '../../i18n/index.ts';
import { playCardFlip, playUiTap } from '../../utils/soundEffects.ts';
import { GameCard } from '../GameCard.tsx';
import type { CostCardType } from '../GameCard.tsx';
import { ResourceIcon } from '../ResourceIcon.tsx';
import { RESOURCE_META, RESOURCE_ORDER } from '../resourceMeta.ts';
import { GameIcon } from './GameIcons.tsx';
import {
  getManeuverBuyBlocker,
  getManeuverPlayBlocker,
  getMissingForManeuver,
  groupUnplayedManeuvers,
  mapCardTypeToVisual,
} from './maneuverInfo.ts';

const COST_CARD_ORDER: readonly CostCardType[] = ['route', 'port', 'citadel', 'maneuver'];

export interface PlayManeuverOptions {
  readonly resources?: readonly [ResourceType, ResourceType];
  readonly resource?: ResourceType;
}

/**
 * Everything the player holds, in big readable cards: the maneuvers first (what they do,
 * and why one cannot be bought or played right now), then the resources, the captain and
 * the costs. A responsive grid that uses the width of a desktop and stacks on a phone.
 */
export function CardsPanel({
  state,
  viewer,
  captainStatus,
  onBuyManeuver,
  onPlayManeuver,
  onChooseVolcano,
  onClose,
}: {
  readonly state: GameState;
  readonly viewer: PlayerState;
  /** Whether the captain's ability is still available, as the captain sheet says it. */
  readonly captainStatus: string;
  readonly onBuyManeuver: () => void;
  readonly onPlayManeuver: (card: ManeuverCard, options?: PlayManeuverOptions) => void;
  /** Filón de Obsidiana: the volcano is chosen on the board, among the valid ones. */
  readonly onChooseVolcano: (card: ManeuverCard) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const [picking, setPicking] = useState<ManeuverCard | null>(null);
  const [pickA, setPickA] = useState<ResourceType>('wood');
  const [pickB, setPickB] = useState<ResourceType>('ore');

  const buyBlocker = getManeuverBuyBlocker(state, viewer);
  const missing = getMissingForManeuver(viewer);
  const groups = groupUnplayedManeuvers(viewer.maneuverCards);

  const play = (card: ManeuverCard) => {
    if (card.type === 'year_of_plenty' || card.type === 'monopoly') {
      playUiTap();
      setPicking(card);
      return;
    }
    if (card.type === 'obsidian_vein') {
      playUiTap();
      onChooseVolcano(card);
      onClose();
      return;
    }
    onPlayManeuver(card);
    onClose();
  };

  const resourcePicker = (value: ResourceType, onChange: (res: ResourceType) => void, key: string) => (
    <div className="trade-options" role="radiogroup">
      {RESOURCE_ORDER.map((res) => (
        <button
          key={`${key}-${res}`}
          type="button"
          role="radio"
          aria-checked={value === res}
          className={`trade-chip ${value === res ? 'is-selected' : ''}`}
          onClick={() => onChange(res)}
        >
          <ResourceIcon resource={res} size={18} />
          <span>{RESOURCE_META[res].shortLabel}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card cards-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cards-panel-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="cards-panel-title">{t.cardsPanel.title}</h2>
          <button type="button" className="log-close-btn" onClick={onClose} aria-label={t.game.closeCards}>
            <GameIcon name="close" size={18} />
          </button>
        </div>

        <div className="cards-panel-body">
          {/* ---------- Maneuvers ---------- */}
          <section className="cards-panel-section is-maneuvers" aria-labelledby="cards-panel-maneuvers">
            <header className="cards-panel-head">
              <h3 id="cards-panel-maneuvers">
                <GameIcon name="card" size={18} />
                {t.cardsPanel.maneuvers}
              </h3>
              <span className="cards-panel-chip">{t.cardsPanel.deckLeft(state.maneuverDeck.length)}</span>
            </header>
            <p className="cards-panel-intro">{t.cardsPanel.maneuversIntro}</p>

            <div className="maneuver-buy-bar">
              <span className="maneuver-cost" aria-label={t.cardsPanel.cost}>
                {(Object.entries(MANEUVER_COST) as [ResourceType, number][]).map(([res, amount]) => (
                  <span key={res} className={`cost-chip ${missing.includes(res) ? 'is-missing' : ''}`}>
                    <ResourceIcon resource={res} size={16} />
                    {amount}
                  </span>
                ))}
              </span>
              <button
                type="button"
                className="maneuver-buy-btn"
                disabled={buyBlocker !== null}
                aria-describedby={buyBlocker ? 'maneuver-buy-reason' : undefined}
                onClick={() => {
                  playCardFlip();
                  onBuyManeuver();
                }}
              >
                <GameIcon name="card" size={18} />
                {t.cardsPanel.buy}
              </button>
              {buyBlocker && (
                <p className="maneuver-reason" id="maneuver-buy-reason">
                  {buyBlocker === 'cannot_afford' && missing.length > 0
                    ? t.cardsPanel.missing(missing.map((res) => RESOURCE_META[res].label).join(', '))
                    : t.cardsPanel.buyBlocked[buyBlocker]}
                </p>
              )}
            </div>

            {groups.length === 0 ? (
              <p className="cards-panel-empty">{t.cardsPanel.noManeuvers}</p>
            ) : (
              <ul className="cards-grid maneuver-grid">
                {groups.map(({ type, cards }) => {
                  // Of several copies, the one that can be played first
                  const best =
                    cards.find((c) => getManeuverPlayBlocker(state, viewer, c) === null) ?? cards[0];
                  const blocker = getManeuverPlayBlocker(state, viewer, best);
                  const reasonId = `maneuver-reason-${best.id}`;
                  return (
                    <li key={type} className={`maneuver-tile is-${type} ${blocker ? 'is-blocked' : 'is-playable'}`}>
                      <div className="maneuver-tile-card">
                        <GameCard variant="maneuver" maneuverKind={mapCardTypeToVisual(type)} flipped size="lg" />
                        {cards.length > 1 && <span className="maneuver-copies">×{cards.length}</span>}
                      </div>
                      <p className="maneuver-help">{t.cardsPanel.help[type]}</p>
                      {type === 'victory_point' ? (
                        <span className="vp-hidden-tag">{t.cardsPanel.playBlocked.victory_point}</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="maneuver-play-btn"
                            disabled={blocker !== null}
                            aria-describedby={blocker ? reasonId : undefined}
                            onClick={() => play(best)}
                          >
                            {t.cardsPanel.play}
                          </button>
                          {blocker && (
                            <p className="maneuver-reason" id={reasonId}>
                              {t.cardsPanel.playBlocked[blocker]}
                            </p>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="cards-panel-note">
              <GameIcon name="shield" size={14} />
              {t.cardsPanel.lookouts(viewer.knightsPlayed, LARGEST_ARMY_MIN_KNIGHTS)}
            </p>

            {picking && (
              <div className="maneuver-picker-box" role="group" aria-label={t.game.pickTwo}>
                <strong>{picking.type === 'year_of_plenty' ? t.game.pickTwo : t.game.pickMonopoly}</strong>
                {resourcePicker(pickA, setPickA, 'a')}
                {picking.type === 'year_of_plenty' && resourcePicker(pickB, setPickB, 'b')}
                <div className="victory-actions">
                  <button
                    type="button"
                    className="primary-cta-btn cta-roll"
                    onClick={() => {
                      onPlayManeuver(
                        picking,
                        picking.type === 'year_of_plenty' ? { resources: [pickA, pickB] } : { resource: pickA },
                      );
                      setPicking(null);
                      onClose();
                    }}
                  >
                    {t.game.confirmManeuver}
                  </button>
                  <button type="button" className="top-btn victory-secondary-btn" onClick={() => setPicking(null)}>
                    {t.game.cancel}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ---------- Resources ---------- */}
          <section className="cards-panel-section" aria-labelledby="cards-panel-resources">
            <header className="cards-panel-head">
              <h3 id="cards-panel-resources">{t.cardsPanel.resources}</h3>
            </header>
            <ul className="cards-grid resource-grid">
              {RESOURCE_ORDER.map((res) => (
                <li key={res}>
                  <GameCard variant="resource" resource={res} count={viewer.resources[res]} size="lg" />
                </li>
              ))}
            </ul>
          </section>

          {/* ---------- Captain ---------- */}
          <section className="cards-panel-section is-captain" aria-labelledby="cards-panel-captain">
            <header className="cards-panel-head">
              <h3 id="cards-panel-captain">{t.cardsPanel.captain}</h3>
              <span className="cards-panel-chip">{showName(viewer.name)}</span>
            </header>
            <div className="captain-panel-card">
              <GameCard variant="captain" captainId={viewer.captainId} size="xl" />
            </div>
            <p className="cards-panel-note">{captainStatus}</p>
          </section>

          {/* ---------- Costs ---------- */}
          <section className="cards-panel-section" aria-labelledby="cards-panel-costs">
            <header className="cards-panel-head">
              <h3 id="cards-panel-costs">{t.cardsPanel.costs}</h3>
            </header>
            <ul className="cards-grid cost-grid">
              {COST_CARD_ORDER.map((costType) => (
                <li key={costType}>
                  <GameCard variant="cost" costType={costType} size="lg" />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
