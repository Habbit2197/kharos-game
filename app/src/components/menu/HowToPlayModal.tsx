import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CAPTAIN_ORDER } from '../../core/captains.ts';
import {
  BANK_TRADE_RATIO,
  CITY_COST,
  DISCARD_HAND_LIMIT,
  LARGEST_ARMY_BONUS_VP,
  LARGEST_ARMY_MIN_KNIGHTS,
  LONGEST_ROAD_BONUS_VP,
  LONGEST_ROAD_MIN_LENGTH,
  MANEUVER_COST,
  MANEUVER_DECK_COUNTS,
  MAX_CITIES_PER_PLAYER,
  MAX_ROADS_PER_PLAYER,
  MAX_SETTLEMENTS_PER_PLAYER,
  MAX_SHIPS_PER_PLAYER,
  ROAD_COST,
  SETTLEMENT_COST,
  SHIP_COST,
  TIDE_TRADE_COST,
} from '../../core/gameEngine.ts';
import type { ResourceCost } from '../../core/gameEngine.ts';
import { GRAND_FLEET_MIN_PLAYERS, SPECIAL_BUILD_SECONDS, VICTORY_TARGETS } from '../../core/gameOptions.ts';
import { ENCLAVE_TYPES, TIDE_CYCLE, TIDE_TURNS } from '../../core/obsidianRules.ts';
import { getAllianceTarget } from '../../core/teams.ts';
import type { ResourceType } from '../../core/types.ts';
import { getMissingMedal } from '../../utils/achievements.ts';
import { playUiTap } from '../../utils/soundEffects.ts';
import { CaptainEmblem } from '../CaptainEmblem.tsx';
import { GameIcon } from '../hud/GameIcons.tsx';
import { MANEUVER_TYPE_ORDER, mapCardTypeToVisual } from '../hud/maneuverInfo.ts';
import type { GameIconName } from '../hud/GameIcons.tsx';
import { TIDE_ICONS } from '../hud/tideIcons.ts';
import { ResourceIcon } from '../ResourceIcon.tsx';
import { RESOURCE_META } from '../resourceMeta.ts';
import { CAPTAINS, ENCLAVES, TIDES } from '../../i18n/game.ts';
import { getT, useT } from '../../i18n/index.ts';

type GuideTab = 'goal' | 'turn' | 'obsidian' | 'costs' | 'maneuvers' | 'corsair' | 'captains';

const TABS: readonly { readonly id: GuideTab; readonly label: string; readonly icon: GameIconName }[] = [
  { id: 'goal', get label() { return getT().guide.tabGoal; }, icon: 'trophy' },
  { id: 'turn', get label() { return getT().guide.tabTurn; }, icon: 'dice' },
  { id: 'obsidian', get label() { return getT().guide.tabEnclaves; }, icon: 'waves' },
  { id: 'costs', get label() { return getT().guide.tabCosts; }, icon: 'port' },
  { id: 'maneuvers', get label() { return getT().cardsPanel.maneuvers; }, icon: 'card' },
  { id: 'corsair', get label() { return getT().guide.tabCorsair; }, icon: 'corsair' },
  { id: 'captains', get label() { return getT().guide.tabCaptains; }, icon: 'helm' },
];

function Row({
  icon,
  title,
  aside,
  children,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly aside?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <li className="guide-row">
      <span className="guide-row-icon">{icon}</span>
      <div>
        <strong>{title}</strong>
        {children && <p>{children}</p>}
      </div>
      {aside && <span className="guide-row-aside">{aside}</span>}
    </li>
  );
}

function Cost({ cost }: { readonly cost: ResourceCost }) {
  return (
    <span className="guide-cost">
      {(Object.keys(cost) as ResourceType[]).map((res) => (
        <span key={res} title={RESOURCE_META[res].label}>
          {cost[res]}
          <ResourceIcon resource={res} size={16} />
        </span>
      ))}
    </span>
  );
}

function GuideContent({ tab }: { readonly tab: GuideTab }) {
  const t = useT();
  switch (tab) {
    case 'goal':
      return (
        <>
          <p>
            {t.guide.goalIntro(VICTORY_TARGETS.join(', '))}
          </p>
          <ul>
            <Row icon={<GameIcon name="port" size={18} />} title={t.guide.port} aside={t.guide.onePoint} />
            <Row icon={<GameIcon name="citadel" size={18} />} title={t.guide.citadel} aside={t.guide.twoPoints} />
            <Row icon={<GameIcon name="road" size={18} />} title={t.guide.tradeRoute} aside={t.guide.routeBonus(LONGEST_ROAD_BONUS_VP)}>
              {t.guide.tradeRouteText(LONGEST_ROAD_MIN_LENGTH)}
            </Row>
            <Row icon={<GameIcon name="shield" size={18} />} title={t.guide.army} aside={t.guide.armyBonus(LARGEST_ARMY_BONUS_VP)}>
              {t.guide.armyText(LARGEST_ARMY_MIN_KNIGHTS)}
            </Row>
            <Row icon={<GameIcon name="compass" size={18} />} title={t.guide.expedition} aside={t.guide.plusOnePoint}>
              {t.guide.expeditionText}
            </Row>
          </ul>
        </>
      );
    case 'turn':
      return (
        <>
          <ol>
            <Row icon="1" title={t.guide.roll}>
              {t.guide.rollText}
            </Row>
            <Row icon="2" title={t.guide.trade}>
              {t.guide.tradeText(BANK_TRADE_RATIO, TIDE_TRADE_COST)}
            </Row>
            <Row icon="3" title={t.guide.build}>
              {t.guide.buildText}
            </Row>
            <Row icon="4" title={t.guide.endTurn}>
              {t.guide.endTurnText}
            </Row>
          </ol>
          <ul>
            <Row icon={<GameIcon name="helm" size={18} />} title={t.guide.fleet(GRAND_FLEET_MIN_PLAYERS)}>
              {t.guide.fleetText(SPECIAL_BUILD_SECONDS)}
            </Row>
            <Row icon={<GameIcon name="shield" size={18} />} title={t.guide.alliances}>
              {t.guide.alliancesText(getAllianceTarget(4) ?? '', getAllianceTarget(6) ?? '')}
            </Row>
            <Row icon={<GameIcon name="ship" size={18} />} title={t.guide.ships}>
              {t.guide.shipsText}
            </Row>
            <Row icon={<GameIcon name="hand" size={18} />} title={t.guide.islets}>
              {t.guide.isletsText}
            </Row>
          </ul>
        </>
      );
    case 'obsidian':
      return (
        <>
          <p>
            {t.guide.enclavesIntro}
          </p>
          <ul>
            {ENCLAVE_TYPES.map((id) => (
              <Row key={id} icon={<GameIcon name={id} size={18} />} title={ENCLAVES[id].name}>
                {ENCLAVES[id].effect}
              </Row>
            ))}
          </ul>
          <p>{t.guide.tidesIntro(TIDE_TURNS)}</p>
          <ul>
            {TIDE_CYCLE.map((id) => (
              <Row key={id} icon={<GameIcon name={TIDE_ICONS[id]} size={18} />} title={TIDES[id].name}>
                {TIDES[id].effect}
              </Row>
            ))}
          </ul>
          <p>{t.guide.classicNote}</p>
        </>
      );
    case 'costs':
      return (
        <ul>
          <Row icon={<GameIcon name="road" size={18} />} title={t.guide.route} aside={<Cost cost={ROAD_COST} />}>
            {t.guide.routeText(MAX_ROADS_PER_PLAYER)}
          </Row>
          <Row icon={<GameIcon name="ship" size={18} />} title={t.guide.ship} aside={<Cost cost={SHIP_COST} />}>
            {t.guide.shipText(MAX_SHIPS_PER_PLAYER)}
          </Row>
          <Row icon={<GameIcon name="port" size={18} />} title={t.guide.port} aside={<Cost cost={SETTLEMENT_COST} />}>
            {t.guide.portText(MAX_SETTLEMENTS_PER_PLAYER)}
          </Row>
          <Row icon={<GameIcon name="citadel" size={18} />} title={t.guide.citadel} aside={<Cost cost={CITY_COST} />}>
            {t.guide.citadelText(MAX_CITIES_PER_PLAYER)}
          </Row>
          <Row icon={<GameIcon name="card" size={18} />} title={t.guide.maneuver} aside={<Cost cost={MANEUVER_COST} />}>
            {t.guide.maneuverText}
          </Row>
          <li className="guide-legend">
            {(Object.keys(RESOURCE_META) as ResourceType[]).map((res) => (
              <span key={res}>
                <ResourceIcon resource={res} size={14} /> {RESOURCE_META[res].label}
              </span>
            ))}
          </li>
        </ul>
      );
    case 'maneuvers':
      return (
        <>
          <p>{t.cardsPanel.maneuversIntro}</p>
          <p>
            <Cost cost={MANEUVER_COST} />
          </p>
          <ul>
            {MANEUVER_TYPE_ORDER.map((type) => (
              <Row
                key={type}
                icon={<GameIcon name={type === 'knight' ? 'shield' : type === 'victory_point' ? 'trophy' : 'card'} size={18} />}
                title={getT().gameCard[mapCardTypeToVisual(type)]}
                aside={`×${MANEUVER_DECK_COUNTS[type]}`}
              >
                {t.cardsPanel.help[type]}
              </Row>
            ))}
          </ul>
          <p>{t.guide.maneuversWhere}</p>
        </>
      );
    case 'corsair':
      return (
        <>
          <p>{t.guide.sevenIntro}</p>
          <ol>
            <Row icon="1" title={t.guide.discard}>
              {t.guide.discardText(DISCARD_HAND_LIMIT)}
            </Row>
            <Row icon="2" title={t.guide.block}>
              {t.guide.blockText}
            </Row>
            <Row icon="3" title={t.guide.board}>
              {t.guide.boardText}
            </Row>
          </ol>
          <p>{t.guide.lookoutNote}</p>
          <p>
            {t.guide.pirateNote}
          </p>
        </>
      );
    case 'captains':
      return (
        <ul>
          {CAPTAIN_ORDER.map((id) => {
            const medal = getMissingMedal(id, {});
            return (
              <Row
                key={id}
                icon={<CaptainEmblem captainId={id} size={22} />}
                title={CAPTAINS[id].name}
              >
                {CAPTAINS[id].description}
                {medal && t.guide.medalNote(medal.name)}
              </Row>
            );
          })}
        </ul>
      );
  }
}

export function HowToPlayModal({
  onClose,
  onStartGuided,
}: {
  readonly onClose: () => void;
  readonly onStartGuided: () => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<GuideTab>('goal');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="brass-panel guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="panel-head">
          <h2 id="guide-title">{t.guide.title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.guide.close} autoFocus>
            <GameIcon name="close" size={18} />
          </button>
        </header>
        <div className="guide-tabs" role="tablist" aria-label={t.guide.sections}>
          {TABS.map((item) => (
            <button
              key={item.id}
              id={`guide-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls="guide-panel"
              className={`guide-tab ${tab === item.id ? 'is-active' : ''}`}
              onClick={() => {
                playUiTap();
                setTab(item.id);
              }}
            >
              <GameIcon name={item.icon} size={18} />
              {item.label}
            </button>
          ))}
        </div>
        <div id="guide-panel" className="guide-body" role="tabpanel" aria-labelledby={`guide-tab-${tab}`}>
          <GuideContent tab={tab} />
        </div>
        <footer className="panel-foot">
          <button type="button" className="primary-cta-btn cta-roll" onClick={onStartGuided}>
            {t.guide.guided}
          </button>
        </footer>
      </div>
    </div>
  );
}
