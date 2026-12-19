import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaptainEmblem } from './components/CaptainEmblem.tsx';
import { DiceRoller } from './components/DiceRoller.tsx';
import type { DiceRollResult } from './components/DiceRoller.tsx';
import { GameCard } from './components/GameCard.tsx';
import type { CostCardType, ManeuverKind } from './components/GameCard.tsx';
import { HexBoard } from './components/HexBoard.tsx';
import type {
  BoardSelection,
  BuildMode,
  GhostPiece,
  PlacedBuilding,
} from './components/HexBoard.tsx';
import { DiscardModal } from './components/hud/DiscardModal.tsx';
import { EnclavePicker } from './components/hud/EnclavePicker.tsx';
import { IsletChoiceModal } from './components/hud/IsletChoiceModal.tsx';
import { describeBotActivity } from './components/hud/botActivity.ts';
import type { BotActivity } from './components/hud/botActivity.ts';
import {
  BotActivityPill,
  EventToasts,
  LogTicker,
  PhaseBar,
  StealFx,
} from './components/hud/GameFeedback.tsx';
import type { GameToast, PhaseInfo } from './components/hud/GameFeedback.tsx';
import { GameIcon } from './components/hud/GameIcons.tsx';
import type { GameIconName } from './components/hud/GameIcons.tsx';
import { SoundToggle } from './components/hud/SoundToggle.tsx';
import { ScoreBoard } from './components/hud/ScoreBoard.tsx';
import { TideIndicator, TideSheet } from './components/hud/TideIndicator.tsx';
import { TIDE_ICONS } from './components/hud/tideIcons.ts';
import { TurnClock } from './components/hud/TurnClock.tsx';
import { CardReveal } from './components/hud/CardReveal.tsx';
import { findPlayedCard } from './components/hud/playedCard.ts';
import type { PlayedCard } from './components/hud/playedCard.ts';
import { ReactionBubble, ReactionPicker } from './components/hud/Reactions.tsx';
import { TutorialCoach } from './components/hud/TutorialCoach.tsx';
import { AmbienceSheet, LazyPanel, VictoryModal, VoyageLog } from './components/lazyPanels.tsx';
import { getQuickTrades } from './components/hud/tradeSuggestions.ts';
import { IntroSplash } from './components/menu/IntroSplash.tsx';
import { StartScreen } from './components/menu/StartScreen.tsx';
import { ResourceIcon } from './components/ResourceIcon.tsx';
import { RESOURCE_META, RESOURCE_ORDER } from './components/resourceMeta.ts';
import { IncomingTradeCard, TradeModal } from './components/TradeModal.tsx';
import type { CounterPrefill } from './components/TradeModal.tsx';
import {
  getNextPendingBotDiscarder,
  getNextPendingBotIsletChooser,
  getNextPendingBotTradeResponder,
  respondBotDiscard,
  respondBotIsletChoice,
  respondBotToTradeOffer,
  stepBot,
} from './core/botPlayer.ts';
import {
  completeChapter,
  createCampaignGame,
  getChapterNumber,
  isCampaignComplete,
  settleStalledChapter,
} from './core/campaign.ts';
import type { CampaignChapterId, CampaignProgress } from './core/campaign.ts';
import type { CaptainId } from './core/captains.ts';
import {
  acceptPlayerTrade,
  buildCity,
  buildRoad,
  buildSettlement,
  buildShip,
  buyManeuverCard,
  canAfford,
  chooseIsletResource,
  CITY_COST,
  confirmPlayerTrade,
  counterPlayerTrade,
  createGameState,
  discardResources,
  endTurn,
  getActivePlayer,
  getCartographerWaivedOptions,
  getEffectiveCityCost,
  getLegalCityVertices,
  getLegalPirateHexIds,
  getLegalRoadEdges,
  getLegalRobberHexIds,
  getLegalSettlementVertices,
  getLegalSetupRoadEdges,
  getLegalSetupSettlementVertices,
  getLegalShipEdges,
  getLongestRoadLengths,
  getPendingDiscards,
  getPendingIsletChoices,
  getPlayableManeuverCards,
  getPlayerPieceCounts,
  getPlayerTradeRatios,
  getPublicSidePoints,
  getShips,
  getTotalResourceCards,
  getTradeableBankResources,
  isBuildPhase,
  isMatchWinner,
  MANEUVER_COST,
  movePirate,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  playManeuverCard,
  proposePlayerTrade,
  redeemTideTokens,
  rejectPlayerTrade,
  getRoadCost,
  getShipCost,
  ROAD_COST,
  rollDice,
  SETTLEMENT_COST,
  SHIP_COST,
  stealFromVictim,
  TIDE_TRADE_COST,
  TRADE_ACTION_TYPES,
  tradeWithBank,
} from './core/gameEngine.ts';
import type { ResourceCost } from './core/gameEngine.ts';
import { getBoardSize, normalizeGameOptions } from './core/gameOptions.ts';
import type { GameOptions } from './core/gameOptions.ts';
import { generateBoard, getBoardSizeOf } from './core/hexMath.ts';
import {
  getProductionYield,
  getTideStatus,
  getTideTurns,
  hasObsidianRules,
} from './core/obsidianRules.ts';
import type {
  EnclaveType,
  GameState,
  ManeuverCard,
  ManeuverCardType,
  PlayerConfig,
  PlayerState,
  ResourceType,
  TradeOffer,
} from './core/types.ts';
import { useMultiplayerGame } from './hooks/useMultiplayerGame.ts';
import type { MultiplayerGameAction } from './hooks/useMultiplayerGame.ts';
import { isAllianceMatch } from './core/teams.ts';
import { evaluateAchievements, getCaptainUnlockedBy, unlockAchievements } from './utils/achievements.ts';
import { clearInviteFromUrl, readInviteCode } from './utils/invite.ts';
import { getMusicTension } from './utils/adaptiveMusic.ts';
import { getAmbience } from './utils/ambience.ts';
import { readCampaignProgress, recordChapterWin } from './utils/campaignProgress.ts';
import { readNavigatorSummary } from './utils/navigatorProfile.ts';
import { recordFinishedMatch } from './utils/playerStats.ts';
import { getMatchFeats, getNewTiers, TIER_LABELS } from './utils/trophies.ts';
import { createTutorialGame, getTutorialDice, getTutorialHint, NEW_TUTORIAL } from './utils/tutorial.ts';
import type { TutorialProgress } from './utils/tutorial.ts';
import {
  initOceanAmbience,
  isSoundMuted,
  playBuildCitadel,
  playBuildPort,
  playBuildRoad,
  playCaptainAbility,
  playCardFlip,
  playCoinGain,
  playCorsairAlert,
  playDiceRoll,
  playError,
  playResourceLoss,
  playSteal,
  playTitleGained,
  playTradeConfirm,
  playTurnStart,
  playUiTap,
  playVictoryFanfare,
  setMusicTension,
  toggleSoundMuted,
  triggerHaptic,
} from './utils/soundEffects.ts';
import './App.css';
import { CAPTAINS, TIDES, getCampaignChapter, getCaptainDef, getNextChapter, getTerrainLabel } from './i18n/game.ts';
import { getT, showName, useT, withoutArticle } from './i18n/index.ts';
import { localizeMessage } from './i18n/messages.ts';

interface CampaignRun {
  readonly chapterId: CampaignChapterId;
  readonly captainId: CaptainId;
  /** As it was when the chapter began. */
  readonly progress: CampaignProgress;
}

interface BuildActionDef {
  readonly id: Exclude<BuildMode, null>;
  readonly label: string;
  readonly shortLabel: string;
  readonly cost: ResourceCost;
}

const BUILD_ACTIONS: readonly BuildActionDef[] = [
  {
    id: 'road',
    get label() { return getT().game.buildRoute; },
    get shortLabel() { return getT().game.route; },
    cost: ROAD_COST,
  },
  {
    id: 'ship',
    get label() { return getT().game.buildShip; },
    get shortLabel() { return getT().game.ship; },
    cost: SHIP_COST,
  },
  {
    id: 'settlement',
    get label() { return getT().game.buildPort; },
    get shortLabel() { return getT().game.port; },
    cost: SETTLEMENT_COST,
  },
  {
    id: 'city',
    get label() { return getT().game.buildCitadel; },
    get shortLabel() { return getT().game.citadel; },
    cost: CITY_COST,
  },
];

/** How long the dice spotlight lasts; matches the fade in `.board-fx-produce`. */
const PRODUCTION_HIGHLIGHT_MS = 2400;
const BOT_STEP_MS = 360;
const ONLINE_ROLL_TIMEOUT_MS = 3000;
/** Longer beat after a visible bot move, so its indicator can be read. */
const BOT_STEP_AFTER_ACTIVITY_MS = 900;
/** Beat after a bot plays a card, while it is being shown. */
const BOT_STEP_AFTER_CARD_MS = 1700;

const COST_CARD_ORDER: readonly CostCardType[] = [
  'route',
  'port',
  'citadel',
  'maneuver',
];

const FAN_LAYOUT: readonly {
  readonly rotateDeg: number;
  readonly offsetY: number;
}[] = [
  { rotateDeg: -7, offsetY: 7 },
  { rotateDeg: -3.5, offsetY: 2.5 },
  { rotateDeg: 0, offsetY: 0 },
  { rotateDeg: 3.5, offsetY: 2.5 },
  { rotateDeg: 7, offsetY: 7 },
];

function mapCardTypeToVisual(type: ManeuverCardType): ManeuverKind {
  switch (type) {
    case 'knight':
      return 'corsair';
    case 'road_building':
      return 'tradewind';
    case 'year_of_plenty':
      return 'chart';
    case 'monopoly':
      return 'monopoly';
    case 'victory_point':
      return 'expedition';
  }
}

const MANEUVER_TITLES: Readonly<Record<ManeuverCardType, string>> = {
  get knight() { return getT().game.lookout; },
  get victory_point() { return getT().game.expedition; },
  get road_building() { return getT().game.routeBuilding; },
  get year_of_plenty() { return getT().game.plenty; },
  get monopoly() { return getT().game.monopoly; },
};

/**
 * Who is "looking at the screen": online it is the socket's player; locally it is
 * the active human, or the first human while bots are playing.
 */
function getViewerPlayer(
  state: GameState,
  isOnline: boolean,
  onlinePlayerId: string | null,
): PlayerState {
  const active = getActivePlayer(state);
  if (isOnline) {
    return state.players.find((p) => p.id === onlinePlayerId) ?? active;
  }
  if (!active.isBot) return active;
  return state.players.find((p) => !p.isBot) ?? active;
}

function isCoarsePointer(): boolean {
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function playActionSound(action: MultiplayerGameAction): void {
  switch (action.type) {
    case 'place_setup_settlement':
    case 'build_settlement':
      playBuildPort();
      break;
    case 'place_setup_road':
    case 'build_road':
    case 'build_ship':
      playBuildRoad();
      break;
    case 'build_city':
      playBuildCitadel();
      break;
    case 'move_robber':
    case 'move_pirate':
      playCorsairAlert();
      break;
    case 'choose_islet_resource':
      playCoinGain(1);
      break;
    case 'discard_resources':
      playResourceLoss();
      break;
    case 'buy_maneuver':
    case 'play_maneuver':
      playCardFlip();
      break;
    case 'trade_bank':
    case 'redeem_tide':
    case TRADE_ACTION_TYPES.ACCEPT:
    case TRADE_ACTION_TYPES.CONFIRM:
    case TRADE_ACTION_TYPES.PROPOSE:
    case TRADE_ACTION_TYPES.COUNTER:
      playTradeConfirm();
      break;
    default:
      break;
  }
}

const PIECE_LABELS: Readonly<Record<Exclude<BuildMode, null>, string>> = {
  get road() { return getT().game.seaRoute; },
  get ship() { return getT().game.ship; },
  get settlement() { return getT().game.port; },
  get city() { return getT().game.citadel; },
};

const PIECE_ICONS: Readonly<Record<Exclude<BuildMode, null>, GameIconName>> = {
  road: 'road',
  ship: 'ship',
  settlement: 'port',
  city: 'citadel',
};

function CardAndManeuverModal({
  state,
  viewerPlayer,
  isMyTurn,
  onBuyManeuver,
  onPlayManeuver,
  onClose,
}: {
  readonly state: GameState;
  readonly viewerPlayer: GameState['players'][number];
  readonly isMyTurn: boolean;
  readonly onBuyManeuver: () => void;
  readonly onPlayManeuver: (
    card: ManeuverCard,
    options?: {
      readonly resources?: readonly [ResourceType, ResourceType];
      readonly resource?: ResourceType;
    },
  ) => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const [previewFlipped, setPreviewFlipped] = useState(false);
  const [pickingForCard, setPickingForCard] = useState<ManeuverCard | null>(null);
  const [pickResA, setPickResA] = useState<ResourceType>('wood');
  const [pickResB, setPickResB] = useState<ResourceType>('ore');

  const canBuy =
    isMyTurn &&
    isBuildPhase(state.phase) &&
    state.maneuverDeck.length > 0 &&
    canAfford(viewerPlayer.resources, MANEUVER_COST);

  const playableIds = new Set(
    isMyTurn ? getPlayableManeuverCards(state).map((c) => c.id) : [],
  );
  const ownedUnplayed = viewerPlayer.maneuverCards.filter((c) => !c.played);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card cards-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t.game.cardsLabel}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>{t.game.deck(state.maneuverDeck.length)}</h2>
          <button
            type="button"
            className="log-close-btn"
            onClick={onClose}
            aria-label={t.game.closeCards}
          >
            <GameIcon name="close" size={16} />
          </button>
        </div>

        <div className="cards-modal-section">
          <div className="maneuver-buy-row">
            <span className="trade-label">
              {t.game.hand(ownedUnplayed.length, viewerPlayer.knightsPlayed)}
            </span>
            <button
              type="button"
              className="top-btn flip-toggle-btn"
              disabled={!canBuy}
              onClick={onBuyManeuver}
            >
              {t.game.buyManeuver}
            </button>
          </div>

          {ownedUnplayed.length > 0 ? (
            <div className="owned-maneuver-list">
              {ownedUnplayed.map((card) => {
                const canPlay = playableIds.has(card.id);
                const sameTurnLocked = 
                  card.boughtOnTurn >= state.turnSequence && viewerPlayer.captainId !== 'astronomer';
                return (
                  <div key={card.id} className="owned-maneuver-item">
                    <GameCard
                      variant="maneuver"
                      maneuverKind={mapCardTypeToVisual(card.type)}
                      flipped
                      size="sm"
                    />
                    <span className="owned-maneuver-name">
                      {MANEUVER_TITLES[card.type]}
                    </span>
                    {card.type !== 'victory_point' ? (
                      <button
                        type="button"
                        className="top-btn"
                        disabled={!canPlay}
                        onClick={() => {
                          if (
                            card.type === 'year_of_plenty' ||
                            card.type === 'monopoly'
                          ) {
                            setPickingForCard(card);
                          } else {
                            onPlayManeuver(card);
                            onClose();
                          }
                        }}
                      >
                        {canPlay
                          ? t.game.play
                          : sameTurnLocked
                            ? t.game.nextTurn
                            : t.game.blocked}
                      </button>
                    ) : (
                      <span className="vp-hidden-tag">{t.game.hiddenCard}</span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="maneuver-showcase">
              <div className="maneuver-controls">
                <span className="trade-label">
                  {t.game.flipHint}
                </span>
                <button
                  type="button"
                  className="top-btn flip-toggle-btn"
                  onClick={() => {
                    playCardFlip();
                    setPreviewFlipped((p) => !p);
                  }}
                >
                  {previewFlipped ? t.game.seeBack : t.game.flip}
                </button>
              </div>
              <div className="maneuver-card-stage">
                <GameCard
                  variant="maneuver"
                  maneuverKind="corsair"
                  flipped={previewFlipped}
                  size="lg"
                  onClick={() => {
                    playCardFlip();
                    setPreviewFlipped((p) => !p);
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {pickingForCard && (
          <div className="maneuver-picker-box">
            <strong>
              {pickingForCard.type === 'year_of_plenty'
                ? t.game.pickTwo
                : t.game.pickMonopoly}
            </strong>
            <div className="trade-options">
              {RESOURCE_ORDER.map((res) => (
                <button
                  key={res}
                  type="button"
                  className={`trade-chip ${pickResA === res ? 'is-selected' : ''}`}
                  onClick={() => setPickResA(res)}
                >
                  <ResourceIcon resource={res} size={15} />
                  <span>{RESOURCE_META[res].shortLabel}</span>
                </button>
              ))}
            </div>
            {pickingForCard.type === 'year_of_plenty' && (
              <div className="trade-options">
                {RESOURCE_ORDER.map((res) => (
                  <button
                    key={`b-${res}`}
                    type="button"
                    className={`trade-chip ${pickResB === res ? 'is-selected' : ''}`}
                    onClick={() => setPickResB(res)}
                  >
                    <ResourceIcon resource={res} size={15} />
                    <span>{RESOURCE_META[res].shortLabel}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="victory-actions">
              <button
                type="button"
                className="primary-cta-btn cta-roll"
                onClick={() => {
                  onPlayManeuver(
                    pickingForCard,
                    pickingForCard.type === 'year_of_plenty'
                      ? { resources: [pickResA, pickResB] }
                      : { resource: pickResA },
                  );
                  setPickingForCard(null);
                  onClose();
                }}
              >
                {t.game.confirmManeuver}
              </button>
              <button
                type="button"
                className="top-btn victory-secondary-btn"
                onClick={() => setPickingForCard(null)}
              >
                {t.game.cancel}
              </button>
            </div>
          </div>
        )}

        <div className="cards-modal-section">
          <span className="trade-label">{t.game.costCards}</span>
          <div className="cost-cards-grid">
            {COST_CARD_ORDER.map((costType) => (
              <GameCard
                key={costType}
                variant="cost"
                costType={costType}
                size="sm"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function RobberStealModal({
  state,
  activePlayer,
  onSelectVictim,
}: {
  readonly state: GameState;
  readonly activePlayer: GameState['players'][number];
  readonly onSelectVictim: (victimId: string, chosenResource?: ResourceType) => void;
}) {
  const t = useT();
  const isLookout = activePlayer.captainId === 'lookout';
  const victims = state.pendingStealVictimIds
    .map((id) => state.players.find((p) => p.id === id))
    .filter((p): p is GameState['players'][number] => p !== undefined);

  const [selectedVictimId, setSelectedVictimId] = useState<string>(
    victims[0]?.id ?? '',
  );

  const getAvailableResourcesForVictim = (
    victim: GameState['players'][number],
  ): readonly ResourceType[] => {
    const inspected = state.robberInspectableResources?.[victim.id];
    if (inspected) {
      return inspected;
    }
    return RESOURCE_ORDER.filter((res) => victim.resources[res] > 0);
  };

  return (
    <div className="modal-backdrop">
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t.game.chooseVictim}
      >
        <div className="modal-header">
          <h2>
            {isLookout ? t.game.lookoutSteal : t.game.boarding}
          </h2>
        </div>
        <p className="modal-desc">
          {isLookout
            ? t.game.lookoutStealText
            : state.board.isArchipelago
              ? t.game.stealSeaText
              : t.game.stealText}
        </p>

        {isLookout ? (
          <div className="lookout-steal-box">
            {victims.length > 1 && (
              <div className="trade-target-pills">
                {victims.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`kind-pill ${selectedVictimId === v.id ? 'is-active' : ''}`}
                    onClick={() => setSelectedVictimId(v.id)}
                  >
                    <span
                      className="mini-dot"
                      style={{ backgroundColor: v.color }}
                      aria-hidden="true"
                    />
                    {showName(v.name)}
                  </button>
                ))}
              </div>
            )}

            {(() => {
              const target =
                victims.find((v) => v.id === selectedVictimId) ?? victims[0];
              if (!target) return null;
              const available = getAvailableResourcesForVictim(target);

              return (
                <div className="lookout-resources-grid">
                  {available.map((res) => (
                    <button
                      key={res}
                      type="button"
                      className="trade-chip is-selected"
                      onClick={() => onSelectVictim(target.id, res)}
                    >
                      <ResourceIcon resource={res} size={18} />
                      <span>{t.game.steal(RESOURCE_META[res].shortLabel)}</span>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
        ) : (
          <div className="steal-list">
            {victims.map((victim) => {
              const count =
                victim.publicResourceCount ??
                getTotalResourceCards(victim.resources);
              return (
                <button
                  key={victim.id}
                  type="button"
                  className="steal-btn"
                  onClick={() => onSelectVictim(victim.id)}
                >
                  <span
                    className="player-dot"
                    style={{ backgroundColor: victim.color }}
                    aria-hidden="true"
                  />
                  <strong>{showName(victim.name)}</strong>
                  <span className="steal-cards">{t.game.cardCount(count)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function App() {
  const t = useT();
  const mp = useMultiplayerGame();
  const [inviteCode, setInviteCode] = useState(() => readInviteCode(window.location.search));
  const dismissInvite = useCallback(() => {
    clearInviteFromUrl();
    setInviteCode(null);
  }, []);
  const isInRoom = mp.room !== null;
  useEffect(() => {
    if (isInRoom) dismissInvite();
  }, [dismissInvite, isInRoom]);

  // No intro after a reload in the middle of an online match, nor with an invitation
  const [isIntroDone, setIsIntroDone] = useState(mp.isResuming || inviteCode !== null);
  const finishIntro = useCallback(() => setIsIntroDone(true), []);
  const [localGameState, setLocalGameState] = useState<GameState | null>(null);
  /** Set during a guided practice match, which does not count for records or medals. */
  const [tutorial, setTutorial] = useState<TutorialProgress | null>(null);
  /** Set during a chapter of «La Travesía de Obsidiana». */
  const [campaign, setCampaign] = useState<CampaignRun | null>(null);
  /** Reopens the campaign in the menu after leaving one of its chapters. */
  const [campaignCaptainId, setCampaignCaptainId] = useState<CaptainId | null>(null);
  const [isRollingDice, setIsRollingDice] = useState(false);
  const [highlightedHexIds, setHighlightedHexIds] = useState<readonly string[]>([]);
  const [highlightPulseKey, setHighlightPulseKey] = useState(0);

  const [buildMode, setBuildMode] = useState<BuildMode>(null);
  /** «Rutas y Corsarios»: which corsair answers a 7 or a Vigía. */
  const [isPirateChosen, setIsPirateChosen] = useState(false);
  const [cartographerWaive, setCartographerWaive] = useState<'wood' | 'brick'>('brick');
  const [elevatedCard, setElevatedCard] = useState<ResourceType | null>(null);
  const [isTradeOpen, setIsTradeOpen] = useState(false);
  const [counterPrefill, setCounterPrefill] = useState<CounterPrefill | null>(null);
  const [isLogOpen, setIsLogOpen] = useState(false);
  const closeLog = useCallback(() => setIsLogOpen(false), []);
  const [isCardsOpen, setIsCardsOpen] = useState(false);
  const [isCaptainInfoOpen, setIsCaptainInfoOpen] = useState(false);
  const [isTideOpen, setIsTideOpen] = useState(false);
  const [isAmbienceOpen, setIsAmbienceOpen] = useState(false);
  const [isMuted, setIsMuted] = useState<boolean>(() => isSoundMuted());
  const [pendingPlacement, setPendingPlacement] = useState<GhostPiece | null>(null);
  const [toasts, setToasts] = useState<readonly GameToast[]>([]);
  const toastIdRef = useRef(0);
  const [botActivity, setBotActivity] = useState<BotActivity | null>(null);
  const clearBotActivity = useCallback(() => setBotActivity(null), []);
  const [playedCard, setPlayedCard] = useState<PlayedCard | null>(null);
  const clearPlayedCard = useCallback(() => setPlayedCard(null), []);
  /** Online: «Salir» in the middle of a match asks first, and keeps the seat. */
  const [isLeaveConfirmOpen, setIsLeaveConfirmOpen] = useState(false);

  const rollTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const lastSeenRollIdRef = useRef<number>(0);
  const lastSeenTradeIdRef = useRef<string | null>(null);
  const victoryPlayedRef = useRef<boolean>(false);
  const lastSeenStealRef = useRef<number | null>(null);
  const lastSeenAbilityRef = useRef<number | null>(null);
  const lastSeenDiscoveryRef = useRef<number | null>(null);
  const lastSeenGiftRef = useRef<number | null>(null);
  const titleOwnersRef = useRef<{ route: string | null; army: string | null }>({
    route: null,
    army: null,
  });
  const prevStateRef = useRef<GameState | null>(null);
  const botStepDelayRef = useRef(BOT_STEP_MS);

  useEffect(() => initOceanAmbience(), []);

  const openAmbience = () => {
    playUiTap();
    setIsAmbienceOpen(true);
  };

  const toggleMute = () => {
    setIsMuted(toggleSoundMuted());
    playUiTap();
  };

  const isOnline = mp.gameState !== null;
  const gameState = isOnline ? mp.gameState : localGameState;
  const viewer = gameState ? getViewerPlayer(gameState, isOnline, mp.playerId) : null;
  const viewerId = viewer?.id ?? null;

  const pushToast = useCallback((toast: Omit<GameToast, 'id'>) => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Online: who holds a seat without connection, and the news when someone drops or comes back
  const onlineRoom = mp.room;
  const awayIds = useMemo(
    () =>
      new Set(
        (onlineRoom?.started ? onlineRoom.players : [])
          .filter((p) => !p.connected && !p.isBot)
          .map((p) => p.id),
      ),
    [onlineRoom],
  );
  const awayPrevRef = useRef<{ code: string; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    const code = onlineRoom?.started ? onlineRoom.code : null;
    const prev = awayPrevRef.current;
    awayPrevRef.current = code ? { code, ids: awayIds } : null;
    if (!code || prev?.code !== code) return;
    for (const id of awayIds) {
      if (prev.ids.has(id) || id === mp.playerId) continue;
      const who = onlineRoom?.players.find((p) => p.id === id);
      if (!who) continue;
      pushToast({
        icon: 'wind',
        tone: 'info',
        accent: who.color,
        title: getT().game.playerAway(showName(who.name)),
        message: getT().game.playerAwayHint,
      });
    }
  }, [awayIds, mp.playerId, onlineRoom, pushToast]);
  const returnedKey = mp.returned?.key ?? null;
  useEffect(() => {
    const back = mp.returned;
    if (!back || back.playerId === mp.playerId) return;
    const color = mp.room?.players.find((p) => p.id === back.playerId)?.color ?? '#e2c27a';
    pushToast({
      icon: 'anchor',
      tone: 'info',
      accent: color,
      title: getT().game.playerReturned(showName(back.name)),
      message: getT().game.playerReturnedHint,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnedKey]);

  const clearTimers = () => {
    if (rollTimerRef.current !== null) {
      window.clearTimeout(rollTimerRef.current);
      rollTimerRef.current = null;
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, []);

  // Entering a match (new, or rejoined after a reload): what already happened is not
  // news. Declared before the effects below so they see these refs up to date.
  const hasGame = gameState !== null;
  useEffect(() => {
    if (!gameState) return;
    lastSeenRollIdRef.current = gameState.lastRoll?.rollId ?? 0;
    lastSeenStealRef.current = gameState.lastSteal?.id ?? null;
    lastSeenAbilityRef.current = gameState.lastCaptainAbility?.id ?? null;
    lastSeenDiscoveryRef.current = gameState.lastDiscovery?.id ?? null;
    lastSeenGiftRef.current = gameState.lastGift?.id ?? null;
    titleOwnersRef.current = {
      route: gameState.longestRoadOwnerId,
      army: gameState.largestArmyOwnerId,
    };
    victoryPlayedRef.current = gameState.phase === 'GAME_OVER';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasGame]);

  // Flash producing hexes and trigger corsair sound whenever a new roll arrives
  const latestRollId = gameState?.lastRoll?.rollId ?? 0;
  const latestRollTotal = gameState?.lastRoll?.total ?? null;
  const latestProducingIds = gameState?.lastRoll?.producingHexIds;

  useEffect(() => {
    if (latestRollId <= lastSeenRollIdRef.current) {
      return;
    }
    lastSeenRollIdRef.current = latestRollId;
    if (isOnline) {
      // The server has answered: let the dice land
      setIsRollingDice(false);
    }
    if (latestRollTotal === 7) {
      playCorsairAlert();
    }
    const ids = latestProducingIds ?? [];
    setHighlightedHexIds(ids);
    setHighlightPulseKey((k) => k + 1);

    // Coins clink when the viewer's chips land in their hand
    if (gameState && viewerId) {
      let gained = 0;
      for (const hexId of ids) {
        const hex = gameState.board.hexesById[hexId];
        // The islets pay once their owner has chosen
        if (hex?.isObsidianIslet) continue;
        for (const vId of hex?.vertexIds ?? []) {
          const b = gameState.buildings[vId];
          if (hex && b?.ownerId === viewerId) gained += getProductionYield(gameState, hex, b);
        }
      }
      if (gained > 0) {
        window.setTimeout(() => playCoinGain(gained), 1450);
      }
    }

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    if (ids.length > 0) {
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedHexIds([]);
        highlightTimerRef.current = null;
      }, PRODUCTION_HIGHLIGHT_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestProducingIds, latestRollId, latestRollTotal]);

  const currentPhase = gameState?.phase;
  useEffect(() => {
    if (currentPhase === 'GAME_OVER' && !victoryPlayedRef.current) {
      victoryPlayedRef.current = true;
      playVictoryFanfare();
    } else if (currentPhase !== 'GAME_OVER') {
      victoryPlayedRef.current = false;
    }
  }, [currentPhase]);

  // Personal record, trophies and campaign: finished matches only. Pass & play is skipped because several
  // people share the device and there is no single "player" to credit.
  const matchRecordedRef = useRef(false);
  const onlinePlayerId = mp.playerId;
  const onlineRoomCode = mp.room?.code ?? null;
  useEffect(() => {
    if (!gameState || gameState.phase !== 'GAME_OVER') {
      matchRecordedRef.current = false;
      return;
    }
    if (matchRecordedRef.current || tutorial) return;
    const humans = gameState.players.filter((p) => !p.isBot);
    const me = isOnline
      ? gameState.players.find((p) => p.id === onlinePlayerId)
      : humans.length === 1
        ? humans[0]
        : undefined;
    if (!me || (isOnline && !onlineRoomCode)) return;
    matchRecordedRef.current = true;
    const hasWon = isMatchWinner(gameState, me.id);
    const before = readNavigatorSummary();
    recordFinishedMatch({
      captainId: me.captainId,
      won: hasWon,
      feats: getMatchFeats(gameState, me.id, { isNight: getAmbience() === 'night' }),
      matchId: isOnline ? `${onlineRoomCode}:${gameState.nextLogId}` : null,
    });
    // A win opens the next chapter
    if (campaign && hasWon) recordChapterWin(campaign.chapterId);

    const after = readNavigatorSummary();
    const climbed = getNewTiers(before, after);
    const isPromoted = after.rank !== before.rank;
    if (climbed.length === 0 && !isPromoted) return;
    pushToast({
      icon: 'trophy',
      tone: 'title',
      accent: '#e2c27a',
      title: isPromoted ? getT().game.newRank(after.rank.name) : climbed.length === 1 ? getT().game.newTrophy : getT().game.newTrophies,
      message:
        climbed.map(({ trophy, tier }) => `${trophy.name}, ${TIER_LABELS[tier!]}`).join(' · ') ||
        getT().game.xp(after.xp),
    });
  }, [campaign, gameState, isOnline, onlinePlayerId, onlineRoomCode, pushToast, tutorial]);

  // Nautical medals, for the same player as the record above
  useEffect(() => {
    if (!gameState || tutorial) return;
    const humans = gameState.players.filter((p) => !p.isBot);
    const meId = isOnline ? onlinePlayerId : humans.length === 1 ? humans[0].id : null;
    if (!meId) return;
    const earned = evaluateAchievements(gameState, meId);
    if (earned.length === 0) return;
    const fresh = unlockAchievements(earned);
    if (fresh.length === 0) return;
    pushToast({
      icon: 'trophy',
      tone: 'title',
      accent: '#e2c27a',
      title: fresh.length === 1 ? getT().game.newMedal : getT().game.newMedals(fresh.length),
      message: fresh
        .map((medal) => {
          const captainId = getCaptainUnlockedBy(medal.id);
          return captainId ? getT().game.opensCaptain(medal.name, CAPTAINS[captainId].name) : medal.name;
        })
        .join(' · '),
    });
  }, [gameState, isOnline, onlinePlayerId, pushToast, tutorial]);

  const musicTension = gameState ? getMusicTension(gameState) : null;
  useEffect(() => setMusicTension(musicTension), [musicTension]);
  useEffect(() => () => setMusicTension(null), []);

  // Corsair robbery: animate the stolen card between scoreboard chips
  const lastStealId = gameState?.lastSteal?.id ?? null;
  const [stealFx, setStealFx] = useState<GameState['lastSteal']>(null);
  useEffect(() => {
    if (lastStealId === null || lastStealId === lastSeenStealRef.current) return;
    lastSeenStealRef.current = lastStealId;
    const steal = gameState?.lastSteal ?? null;
    if (!steal) return;
    setStealFx(steal);
    if (steal.victimId === viewerId) {
      playResourceLoss();
    } else {
      playSteal();
    }
    const timer = window.setTimeout(() => setStealFx(null), 1300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastStealId]);

  // Captain abilities: shimmering toast in the captain's colour
  const lastAbilityId = gameState?.lastCaptainAbility?.id ?? null;
  useEffect(() => {
    if (lastAbilityId === null || lastAbilityId === lastSeenAbilityRef.current) return;
    lastSeenAbilityRef.current = lastAbilityId;
    const ability = gameState?.lastCaptainAbility;
    if (!ability) return;
    const captain = CAPTAINS[ability.captainId];
    const owner = gameState?.players.find((p) => p.id === ability.playerId);
    playCaptainAbility();
    // Bots announce theirs in the activity pill
    if (owner?.isBot) return;
    pushToast({
      icon: 'spark',
      tone: 'ability',
      accent: captain.accentColor,
      title: `${captain.name} · ${owner?.name ?? ''}`,
      message: localizeMessage(ability.message),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAbilityId]);

  // Tiles cleared of fog (bots announce theirs in the activity pill)
  const lastDiscoveryId = gameState?.lastDiscovery?.id ?? null;
  useEffect(() => {
    if (lastDiscoveryId === lastSeenDiscoveryRef.current) return;
    lastSeenDiscoveryRef.current = lastDiscoveryId;
    const find = gameState?.lastDiscovery;
    const finder = gameState?.players.find((p) => p.id === find?.playerId);
    if (!find || !finder || finder.isBot) return;
    const names = find.hexIds.map((id) => {
      const hex = gameState?.board.hexesById[id];
      return hex ? `${getTerrainLabel(hex.terrain)}${hex.numberToken ? ` (${hex.numberToken})` : ''}` : '';
    });
    if (finder.id === viewerId) playCoinGain(find.hexIds.length);
    pushToast({
      icon: 'compass',
      tone: 'ability',
      accent: finder.color,
      title: getT().game.clearsFog(showName(finder.name)),
      message: `${names.join(getT().app.and)} · +${find.hexIds.length} ${find.hexIds.length === 1 ? getT().game.oneResource : getT().game.resources}`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastDiscoveryId]);

  // The tide turns for everyone at once
  const currentTide = gameState ? (getTideStatus(gameState)?.current ?? null) : null;
  const lastSeenTideRef = useRef(currentTide);
  useEffect(() => {
    const before = lastSeenTideRef.current;
    lastSeenTideRef.current = currentTide;
    if (currentTide === null || before === null || before === currentTide) return;
    // A new match starts over from the first tide
    if (gameState?.turnSequence === 1) return;
    pushToast({
      icon: TIDE_ICONS[currentTide],
      tone: 'info',
      accent: '#7ac4be',
      title: getT().game.tideChanges(TIDES[currentTide].name),
      message: TIDES[currentTide].effect,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTide]);

  // Cards given to an ally arrive without an offer to answer
  const lastGiftId = gameState?.lastGift?.id ?? null;
  useEffect(() => {
    if (lastGiftId === lastSeenGiftRef.current) return;
    lastSeenGiftRef.current = lastGiftId;
    const gift = gameState?.lastGift;
    const giver = gameState?.players.find((p) => p.id === gift?.fromPlayerId);
    const receiver = gameState?.players.find((p) => p.id === gift?.toPlayerId);
    if (!gift || !giver || !receiver) return;
    if (receiver.id === viewerId) playCoinGain(getTotalResourceCards(gift.cards));
    pushToast({
      icon: 'trade',
      tone: 'info',
      accent: giver.color,
      title: getT().game.givesCards(showName(giver.name), showName(receiver.name)),
      message: RESOURCE_ORDER.filter((res) => gift.cards[res] > 0)
        .map((res) => `${gift.cards[res]} ${RESOURCE_META[res].label}`)
        .join(' · '),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastGiftId]);

  // Titles (Gran Ruta Comercial / Mayor Ejército) changing hands
  const routeOwnerId = gameState?.longestRoadOwnerId ?? null;
  const armyOwnerId = gameState?.largestArmyOwnerId ?? null;
  useEffect(() => {
    const prev = titleOwnersRef.current;
    titleOwnersRef.current = { route: routeOwnerId, army: armyOwnerId };
    const announce = (ownerId: string | null, previous: string | null, title: string, detail: string) => {
      if (ownerId === previous) return;
      const owner = gameState?.players.find((p) => p.id === ownerId);
      if (owner) {
        playTitleGained();
        pushToast({ icon: 'trophy', tone: 'title', accent: owner.color, title: getT().game.titleWon(showName(owner.name), title), message: getT().game.titleWonText(detail) });
      } else if (previous) {
        const loser = gameState?.players.find((p) => p.id === previous);
        pushToast({ icon: 'trophy', tone: 'info', accent: '#a8a29e', title: getT().game.titleVacant(title), message: loser ? getT().game.titleLost(showName(loser.name)) : undefined });
      }
    };
    announce(routeOwnerId, prev.route, getT().game.theTradeRoute, getT().game.stretches(gameState?.longestRoadLength ?? 0));
    announce(armyOwnerId, prev.army, getT().game.theArmy, getT().game.lookouts(gameState?.largestArmySize ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOwnerId, armyOwnerId]);

  // Ship bell when the turn passes to the viewer
  const activeTurnKey = gameState ? `${gameState.turnSequence}:${getActivePlayer(gameState).id}` : '';
  const viewerIsActive = Boolean(gameState && viewerId && getActivePlayer(gameState).id === viewerId);
  useEffect(() => {
    if (viewerIsActive && (gameState?.phase === 'ROLL_DICE' || gameState?.phase === 'SPECIAL_BUILD')) {
      playTurnStart();
    }
    setPendingPlacement(null);
    setIsPirateChosen(false);
    // A turn cut short by the clock must not leave a tool armed for the special build
    setBuildMode(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTurnKey]);

  // Server-side rejections surface as a soft error toast
  useEffect(() => {
    if (!mp.error || !mp.gameState) return;
    playError();
    pushToast({ icon: 'compass', tone: 'error', accent: '#f87171', title: getT().game.invalid, message: localizeMessage(mp.error) });
    mp.clearError();
  }, [mp, pushToast]);

  // Bots owing a discard after a 7, or owed by an islet, answer automatically
  useEffect(() => {
    if (isOnline || !localGameState) return;
    if (!getNextPendingBotDiscarder(localGameState) && !getNextPendingBotIsletChooser(localGameState)) {
      return;
    }
    const timer = window.setTimeout(() => {
      setLocalGameState((prev) => {
        if (!prev) return prev;
        const discarder = getNextPendingBotDiscarder(prev);
        if (discarder) return respondBotDiscard(prev, discarder.id);
        const chooser = getNextPendingBotIsletChooser(prev);
        return chooser ? respondBotIsletChoice(prev, chooser.id) : prev;
      });
    }, 420);
    return () => window.clearTimeout(timer);
  }, [isOnline, localGameState]);

  // Haptic pulse when receiving a new trade offer
  const activeOfferId = gameState?.activeTradeOffer?.id ?? null;
  useEffect(() => {
    if (activeOfferId && activeOfferId !== lastSeenTradeIdRef.current) {
      lastSeenTradeIdRef.current = activeOfferId;
      triggerHaptic([16, 22, 16]);
    } else if (!activeOfferId) {
      lastSeenTradeIdRef.current = null;
    }
  }, [activeOfferId]);

  // Bot automated evaluation of active player trade offers in Local Vs-Bots mode
  const activeTradeOfferObj = localGameState?.activeTradeOffer ?? null;
  useEffect(() => {
    if (isOnline || !localGameState || !activeTradeOfferObj) {
      return;
    }
    const pendingBot = getNextPendingBotTradeResponder(localGameState);
    if (!pendingBot) {
      return;
    }
    const timer = window.setTimeout(() => {
      setLocalGameState((prev) => {
        if (!prev || !prev.activeTradeOffer) return prev;
        const bot = getNextPendingBotTradeResponder(prev);
        if (!bot) return prev;
        const next = respondBotToTradeOffer(prev, bot.id);
        if (next.activeTradeOffer === null && next.logs[0]?.message.includes('Aceptó')) {
          playTradeConfirm();
        } else {
          playCardFlip();
        }
        return next;
      });
    }, 480);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeTradeOfferObj, isOnline, localGameState]);

  // Announce visible bot moves and give the player time to read them. Declared before
  // the bot loop below, which uses the delay set here.
  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = gameState;
    const activity = prev && gameState ? describeBotActivity(prev, gameState) : null;
    const card = prev && gameState ? findPlayedCard(prev, gameState) : null;
    botStepDelayRef.current = card
      ? BOT_STEP_AFTER_CARD_MS
      : activity
        ? BOT_STEP_AFTER_ACTIVITY_MS
        : BOT_STEP_MS;
    if (activity) setBotActivity(activity);
    if (card) setPlayedCard(card);
  }, [gameState]);

  // Automated AI Bot turn execution in Local Vs-Bots mode (pauses while trade offer open)
  useEffect(() => {
    if (
      isOnline ||
      !localGameState ||
      localGameState.phase === 'GAME_OVER' ||
      localGameState.activeTradeOffer !== null
    ) {
      return;
    }
    const active = getActivePlayer(localGameState);
    if (!active.isBot) {
      return;
    }
    const timer = window.setTimeout(() => {
      setLocalGameState((prev) => {
        if (!prev || prev.phase === 'GAME_OVER' || prev.activeTradeOffer !== null) {
          return prev;
        }
        if (!getActivePlayer(prev).isBot) return prev;
        const next = stepBot(prev, tutorial ? getTutorialDice(prev, tutorial) : undefined);
        return campaign ? settleStalledChapter(next) : next;
      });
    }, botStepDelayRef.current);

    return () => {
      window.clearTimeout(timer);
    };
  }, [campaign, isOnline, localGameState, tutorial]);

  const enterLocalGame = (
    state: GameState,
    { tutorial: progress = null, campaign: run = null }: {
      readonly tutorial?: TutorialProgress | null;
      readonly campaign?: CampaignRun | null;
    } = {},
  ) => {
    clearTimers();
    lastSeenRollIdRef.current = 0;
    lastSeenTradeIdRef.current = null;
    setIsRollingDice(false);
    setHighlightedHexIds([]);
    setBuildMode(null);
    setElevatedCard(null);
    setIsTradeOpen(false);
    setCounterPrefill(null);
    setIsLogOpen(false);
    setIsCardsOpen(false);
    setIsCaptainInfoOpen(false);
    setIsTideOpen(false);
    setIsAmbienceOpen(false);
    setBotActivity(null);
    setPlayedCard(null);
    setTutorial(progress);
    setCampaign(run);
    setLocalGameState(state);
  };

  const startLocalGame = (configs: readonly PlayerConfig[], options: GameOptions) =>
    enterLocalGame(
      createGameState(
        generateBoard(
          Math.random,
          options.mapMode,
          getBoardSize(configs.length, options),
          options.corsairRoutes,
        ),
        configs,
        options.victoryTarget,
        undefined,
        options.ruleset,
      ),
    );

  const startGuidedGame = () => enterLocalGame(createTutorialGame(), { tutorial: NEW_TUTORIAL });

  const startChapter = (chapterId: CampaignChapterId, captainId: CaptainId) => {
    const { title, victoryTarget, rivals } = getCampaignChapter(chapterId);
    enterLocalGame(createCampaignGame(chapterId, captainId), {
      campaign: { chapterId, captainId, progress: readCampaignProgress() },
    });
    pushToast({
      icon: 'volcano',
      tone: 'info',
      accent: '#e2c27a',
      title: t.game.chapter(getChapterNumber(chapterId), title),
      message: t.game.chapterGoal(victoryTarget, rivals.length === 1 ? t.game.oneRival : t.game.rivals(rivals.length)),
    });
  };

  const exitLocalGame = () => {
    clearTimers();
    setIsRollingDice(false);
    setTutorial(null);
    setCampaignCaptainId(campaign?.captainId ?? null);
    setCampaign(null);
    setIsAmbienceOpen(false);
    setLocalGameState(null);
  };

  const handleRegenerateMap = () => {
    if (!localGameState || isOnline) {
      return;
    }
    if (tutorial) {
      startGuidedGame();
      return;
    }
    if (campaign) {
      startChapter(campaign.chapterId, campaign.captainId);
      return;
    }
    const configs: PlayerConfig[] = localGameState.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      botLevel: p.botLevel,
      captainId: p.captainId,
      teamId: p.teamId,
    }));
    startLocalGame(
      configs,
      normalizeGameOptions({
        victoryTarget: localGameState.victoryTarget,
        mapMode: localGameState.board.mapMode,
        grandFleet: getBoardSizeOf(localGameState.board) === 'large',
        corsairRoutes: localGameState.board.isArchipelago,
        alliances: isAllianceMatch(localGameState),
        ruleset: localGameState.ruleset,
      }),
    );
  };

  const applyLocalAction = (
    prev: GameState,
    action: MultiplayerGameAction,
    actingId: string,
  ): GameState => {
    switch (action.type) {
      case 'place_setup_settlement':
        return placeSetupSettlement(prev, action.vertexId);
      case 'place_setup_road':
        return placeSetupRoad(prev, action.edgeId);
      case 'roll_dice':
        return rollDice(prev, tutorial ? getTutorialDice(prev, tutorial) : undefined);
      case 'move_robber':
        return moveRobber(
          prev,
          action.hexId,
          action.victimId,
          undefined,
          action.chosenResource,
        );
      case 'steal_from_victim':
        return stealFromVictim(
          prev,
          action.victimId,
          undefined,
          action.chosenResource,
        );
      case 'move_pirate':
        return movePirate(
          prev,
          action.hexId,
          action.victimId,
          undefined,
          action.chosenResource,
        );
      case 'choose_islet_resource':
        return chooseIsletResource(prev, actingId, action.resource);
      case 'build_road':
        return buildRoad(prev, action.edgeId, action.waivedResource);
      case 'build_ship':
        return buildShip(prev, action.edgeId);
      case 'build_settlement':
        return buildSettlement(prev, action.vertexId);
      case 'build_city':
        return buildCity(prev, action.vertexId, action.enclave);
      case 'buy_maneuver':
        return buyManeuverCard(prev);
      case 'play_maneuver':
        return playManeuverCard(prev, action.cardId, {
          resources: action.resources,
          resource: action.resource,
        });
      case 'trade_bank':
        return tradeWithBank(prev, action.giveResource, action.receiveResource);
      case 'redeem_tide':
        return redeemTideTokens(prev, action.receiveResource);
      case 'discard_resources':
        return discardResources(prev, actingId, action.discard);
      case TRADE_ACTION_TYPES.PROPOSE:
        return proposePlayerTrade(
          prev,
          actingId,
          action.offering,
          action.requesting,
          action.toPlayerId,
        );
      case TRADE_ACTION_TYPES.ACCEPT:
        return acceptPlayerTrade(prev, actingId);
      case TRADE_ACTION_TYPES.REJECT:
        return rejectPlayerTrade(prev, actingId);
      case TRADE_ACTION_TYPES.CONFIRM:
        return confirmPlayerTrade(prev, actingId, action.withPlayerId);
      case TRADE_ACTION_TYPES.COUNTER:
        return counterPlayerTrade(
          prev,
          actingId,
          action.offering,
          action.requesting,
        );
      case 'end_turn':
        return endTurn(prev);
    }
  };

  const dispatchGameAction = (
    action: MultiplayerGameAction,
    actorPlayerId?: string,
  ) => {
    setPendingPlacement(null);

    if (isOnline) {
      playActionSound(action);
      mp.sendAction(action);
      return;
    }
    if (!localGameState) return;

    // Validate locally first so an illegal move never crashes the render loop.
    let next: GameState;
    try {
      next = applyLocalAction(
        localGameState,
        action,
        actorPlayerId ?? getActivePlayer(localGameState).id,
      );
    } catch (err) {
      playError();
      pushToast({
        icon: 'compass',
        tone: 'error',
        accent: '#f87171',
        title: t.game.invalid,
        message: err instanceof Error ? localizeMessage(err.message) : undefined,
      });
      return;
    }
    playActionSound(action);
    if (tutorial && action.type === 'move_robber') {
      setTutorial({ ...tutorial, hasMovedRobber: true });
    }
    setLocalGameState(campaign ? settleStalledChapter(next) : next);
  };

  const handleRollDice = () => {
    if (!gameState || gameState.phase !== 'ROLL_DICE' || isRollingDice) {
      return;
    }
    if (isOnline && getActivePlayer(gameState).id !== mp.playerId) {
      return;
    }
    setIsRollingDice(true);
    setBuildMode(null);
    playDiceRoll();

    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = null;
      dispatchGameAction({ type: 'roll_dice' });
      if (isOnline) {
        // Keep the dice in the air until the result arrives, or give up if it does not
        rollTimerRef.current = window.setTimeout(() => {
          rollTimerRef.current = null;
          setIsRollingDice(false);
        }, ONLINE_ROLL_TIMEOUT_MS);
      } else {
        setIsRollingDice(false);
      }
    }, 450);
  };

  const handleEndTurn = () => {
    if (!gameState || !isBuildPhase(gameState.phase)) {
      return;
    }
    setBuildMode(null);
    setElevatedCard(null);
    setIsTradeOpen(false);
    setCounterPrefill(null);
    setHighlightedHexIds([]);
    dispatchGameAction({ type: 'end_turn' });
  };

  const activePlayer = gameState ? getActivePlayer(gameState) : null;
  const isMyTurn = Boolean(
    gameState &&
      activePlayer &&
      (!isOnline ? !activePlayer.isBot : activePlayer.id === mp.playerId),
  );

  const {
    boardRoads,
    boardShips,
    boardSettlements,
    effectiveBuildMode,
    legalVertexIds,
    legalEdgeIds,
    legalHexIds,
  } = useMemo(() => {
    if (!gameState) {
      return {
        boardRoads: {},
        boardShips: {},
        boardSettlements: {},
        effectiveBuildMode: null as BuildMode,
        legalVertexIds: [] as string[],
        legalEdgeIds: [] as string[],
        legalHexIds: undefined as string[] | undefined,
      };
    }

    const colorByPlayerId: Record<string, string> = {};
    for (const p of gameState.players) {
      colorByPlayerId[p.id] = p.color;
    }

    const roadColors: Record<string, string> = {};
    for (const [edgeId, ownerId] of Object.entries(gameState.roads)) {
      roadColors[edgeId] = colorByPlayerId[ownerId] ?? '#f8fafc';
    }

    const shipColors: Record<string, string> = {};
    for (const [edgeId, ownerId] of Object.entries(getShips(gameState))) {
      shipColors[edgeId] = colorByPlayerId[ownerId] ?? '#f8fafc';
    }

    const buildingVisuals: Record<string, PlacedBuilding> = {};
    for (const [vertexId, b] of Object.entries(gameState.buildings)) {
      buildingVisuals[vertexId] = {
        color: colorByPlayerId[b.ownerId] ?? '#f8fafc',
        isCity: b.type === 'city',
        enclave: b.enclave,
        ownerId: b.ownerId,
      };
    }

    if (!isMyTurn) {
      return {
        boardRoads: roadColors,
        boardShips: shipColors,
        boardSettlements: buildingVisuals,
        effectiveBuildMode: null as BuildMode,
        legalVertexIds: [] as string[],
        legalEdgeIds: [] as string[],
        legalHexIds: undefined as string[] | undefined,
      };
    }

    let mode: BuildMode = null;
    let legalVertices: string[] = [];
    let legalEdges: string[] = [];
    let legalHexes: string[] | undefined = undefined;

    if (
      gameState.phase === 'SETUP_ROUND_1' ||
      gameState.phase === 'SETUP_ROUND_2'
    ) {
      if (gameState.setupStep === 'SETTLEMENT') {
        mode = 'settlement';
        legalVertices = getLegalSetupSettlementVertices(gameState);
      } else if (gameState.setupStep === 'ROAD') {
        mode = 'road';
        legalEdges = getLegalSetupRoadEdges(gameState);
      }
    } else if (gameState.phase === 'MOVE_ROBBER') {
      if (gameState.pendingStealVictimIds.length === 0) {
        legalHexes =
          isPirateChosen && gameState.board.isArchipelago
            ? getLegalPirateHexIds(gameState)
            : getLegalRobberHexIds(gameState);
      }
    } else if (isBuildPhase(gameState.phase)) {
      if (gameState.freeRoadsRemaining > 0) {
        const roadEdges = getLegalRoadEdges(gameState);
        const shipEdges = getLegalShipEdges(gameState);
        // Free routes can be ships too
        const isShip = shipEdges.length > 0 && (buildMode === 'ship' || roadEdges.length === 0);
        mode = isShip ? 'ship' : 'road';
        legalEdges = isShip ? shipEdges : roadEdges;
      } else {
        mode = buildMode;
        if (buildMode === 'road') {
          legalEdges = getLegalRoadEdges(gameState);
        } else if (buildMode === 'ship') {
          legalEdges = getLegalShipEdges(gameState);
        } else if (buildMode === 'settlement') {
          legalVertices = getLegalSettlementVertices(gameState);
        } else if (buildMode === 'city') {
          legalVertices = getLegalCityVertices(gameState);
        }
      }
    }

    return {
      boardRoads: roadColors,
      boardShips: shipColors,
      boardSettlements: buildingVisuals,
      effectiveBuildMode: mode,
      legalVertexIds: legalVertices,
      legalEdgeIds: legalEdges,
      legalHexIds: legalHexes,
    };
  }, [buildMode, gameState, isMyTurn, isPirateChosen]);

  if (!gameState || !activePlayer) {
    return (
      <>
        <StartScreen
          mp={mp}
          isMuted={isMuted}
          onToggleMute={toggleMute}
          onStartLocal={startLocalGame}
          onStartGuided={startGuidedGame}
          onStartCampaign={startChapter}
          campaignCaptainId={campaignCaptainId}
          inviteCode={inviteCode}
          onInviteDismissed={dismissInvite}
        />
        {!isIntroDone && <IntroSplash onDone={finishIntro} />}
      </>
    );
  }

  const hudPlayer = viewer ?? activePlayer;
  const sidePoints = getPublicSidePoints(gameState, hudPlayer);
  const hudCaptain = getCaptainDef(hudPlayer.captainId);
  const effectiveCityCost = getEffectiveCityCost(hudPlayer);
  const roadCost = getRoadCost(gameState, hudPlayer.id);
  const cartographerOptions = getCartographerWaivedOptions(hudPlayer, roadCost);
  const costByAction: Readonly<Partial<Record<Exclude<BuildMode, null>, ResourceCost>>> = {
    road: roadCost,
    ship: getShipCost(gameState, hudPlayer.id),
    city: effectiveCityCost,
  };
  const tide = getTideStatus(gameState);
  const hasWonChapter = campaign !== null && isMatchWinner(gameState, gameState.players[0].id);
  const chapterOutcome = campaign && {
    number: getChapterNumber(campaign.chapterId),
    title: getCampaignChapter(campaign.chapterId).title,
    isWon: hasWonChapter,
    nextTitle: getNextChapter(campaign.chapterId)?.title ?? null,
    hasUnlockedNight:
      hasWonChapter &&
      !isCampaignComplete(campaign.progress) &&
      isCampaignComplete(completeChapter(campaign.progress, campaign.chapterId, 0)),
  };
  /** In «Islas de Obsidiana» a port is upgraded by choosing its enclave. */
  const needsEnclave = (placement: GhostPiece) =>
    placement.piece === 'city' && hasObsidianRules(gameState);

  const diceRollView: DiceRollResult | null = gameState.lastRoll
    ? {
        die1: gameState.lastRoll.die1,
        die2: gameState.lastRoll.die2,
        total: gameState.lastRoll.total,
        rollId: gameState.lastRoll.rollId,
      }
    : null;

  const legalRoadEdgesCount = isMyTurn ? getLegalRoadEdges(gameState).length : 0;
  const legalShipEdgesCount = isMyTurn ? getLegalShipEdges(gameState).length : 0;
  const legalSettlementVerticesCount = isMyTurn
    ? getLegalSettlementVertices(gameState).length
    : 0;
  const legalCityVerticesCount = isMyTurn ? getLegalCityVertices(gameState).length : 0;
  const canOpenTradeModal =
    isMyTurn &&
    gameState.phase === 'MAIN_ACTION' &&
    gameState.activeTradeOffer === null;

  const isArchipelago = gameState.board.isArchipelago === true;
  const isSetupPhase =
    gameState.phase === 'SETUP_ROUND_1' || gameState.phase === 'SETUP_ROUND_2';

  const commitPlacement = (placement: GhostPiece, enclave?: EnclaveType) => {
    if (placement.piece === 'road') {
      if (isSetupPhase) {
        dispatchGameAction({ type: 'place_setup_road', edgeId: placement.id });
      } else {
        const waived =
          gameState.freeRoadsRemaining === 0 && cartographerOptions.length > 0
            ? cartographerOptions.includes(cartographerWaive)
              ? cartographerWaive
              : cartographerOptions[0]
            : undefined;
        dispatchGameAction({ type: 'build_road', edgeId: placement.id, waivedResource: waived });
      }
    } else if (placement.piece === 'ship') {
      dispatchGameAction({ type: 'build_ship', edgeId: placement.id });
    } else if (placement.piece === 'settlement') {
      dispatchGameAction(
        isSetupPhase
          ? { type: 'place_setup_settlement', vertexId: placement.id }
          : { type: 'build_settlement', vertexId: placement.id },
      );
    } else {
      dispatchGameAction({ type: 'build_city', vertexId: placement.id, enclave });
    }
    if (!isSetupPhase) {
      setBuildMode(null);
    }
  };

  /**
   * Touch screens always preview a ghost piece and wait for confirmation (a second
   * tap on the same spot also confirms). Mouse users place directly once a build
   * mode is armed; a direct click without a mode also asks for confirmation.
   */
  const requestPlacement = (placement: GhostPiece, forceConfirm = false) => {
    if (needsEnclave(placement)) {
      playUiTap();
      setPendingPlacement(placement);
      return;
    }
    if (isCoarsePointer() || forceConfirm) {
      if (
        pendingPlacement &&
        pendingPlacement.kind === placement.kind &&
        pendingPlacement.id === placement.id
      ) {
        commitPlacement(placement);
        return;
      }
      playUiTap();
      setPendingPlacement(placement);
      return;
    }
    commitPlacement(placement);
  };

  const handleBoardSelect = (selection: BoardSelection | null) => {
    setElevatedCard(null);
    if (!isMyTurn) {
      return;
    }
    if (!selection) {
      setPendingPlacement(null);
      if (isBuildPhase(gameState.phase) && gameState.freeRoadsRemaining === 0) {
        setBuildMode(null);
      }
      return;
    }

    const ghostFor = (piece: Exclude<BuildMode, null>): GhostPiece => ({
      kind: selection.kind === 'edge' ? 'edge' : 'vertex',
      id: selection.id,
      piece,
      color: hudPlayer.color,
    });

    if (isSetupPhase) {
      if (
        gameState.setupStep === 'SETTLEMENT' &&
        selection.kind === 'vertex' &&
        legalVertexIds.includes(selection.id)
      ) {
        requestPlacement(ghostFor('settlement'));
      } else if (
        gameState.setupStep === 'ROAD' &&
        selection.kind === 'edge' &&
        legalEdgeIds.includes(selection.id)
      ) {
        requestPlacement(ghostFor('road'));
      }
      return;
    }

    if (
      gameState.phase === 'MOVE_ROBBER' &&
      gameState.pendingStealVictimIds.length === 0 &&
      selection.kind === 'hex' &&
      legalHexIds?.includes(selection.id)
    ) {
      dispatchGameAction({
        type: gameState.board.hexesById[selection.id].isSea && isArchipelago ? 'move_pirate' : 'move_robber',
        hexId: selection.id,
      });
      return;
    }

    if (!isBuildPhase(gameState.phase)) {
      return;
    }

    const modeNow = effectiveBuildMode;
    if (modeNow) {
      const isRoute = modeNow === 'road' || modeNow === 'ship';
      if (isRoute && selection.kind === 'edge' && legalEdgeIds.includes(selection.id)) {
        requestPlacement(ghostFor(modeNow));
      } else if (
        !isRoute &&
        selection.kind === 'vertex' &&
        legalVertexIds.includes(selection.id)
      ) {
        requestPlacement(ghostFor(modeNow));
      } else {
        setPendingPlacement(null);
      }
      return;
    }

    // No mode armed: infer the piece from what was tapped and ask to confirm.
    if (selection.kind === 'vertex') {
      if (getLegalCityVertices(gameState).includes(selection.id)) {
        setBuildMode('city');
        requestPlacement(ghostFor('city'), true);
      } else if (getLegalSettlementVertices(gameState).includes(selection.id)) {
        setBuildMode('settlement');
        requestPlacement(ghostFor('settlement'), true);
      }
    } else if (selection.kind === 'edge' && getLegalRoadEdges(gameState).includes(selection.id)) {
      setBuildMode('road');
      requestPlacement(ghostFor('road'), true);
    } else if (selection.kind === 'edge' && getLegalShipEdges(gameState).includes(selection.id)) {
      setBuildMode('ship');
      requestPlacement(ghostFor('ship'), true);
    }
  };

  const tutorialHint =
    tutorial && !tutorial.isDismissed
      ? getTutorialHint(gameState, tutorial, buildMode === 'road')
      : null;

  const phaseLabel =
    gameState.phase === 'SETUP_ROUND_1'
      ? t.game.setup1
      : gameState.phase === 'SETUP_ROUND_2'
        ? t.game.setup2
        : t.game.turn(gameState.turnNumber);

  const isSpecialBuild = gameState.phase === 'SPECIAL_BUILD';
  const pendingDiscards = getPendingDiscards(gameState);
  const discardNames = gameState.players
    .filter((p) => pendingDiscards[p.id] !== undefined)
    .map((p) => p.name.replace(' (IA)', ''));
  const viewerOwes = pendingDiscards[hudPlayer.id];
  const isletChoices = getPendingIsletChoices(gameState);
  const isChoosingCorsair =
    isMyTurn &&
    isArchipelago &&
    gameState.phase === 'MOVE_ROBBER' &&
    discardNames.length === 0 &&
    gameState.pendingStealVictimIds.length === 0;
  const coarse = isCoarsePointer();

  const payingHexCount = highlightedHexIds.filter((id) =>
    gameState.board.hexesById[id]?.vertexIds.some((vId) => gameState.buildings[vId]),
  ).length;

  const phaseInfo: PhaseInfo = (() => {
    if (isOnline && !mp.connected) {
      return {
        step: t.game.noConnection,
        title: t.game.reconnecting,
        hint: t.game.seatKept,
        icon: 'compass',
        tone: 'alert',
      };
    }
    if (gameState.phase === 'GAME_OVER') {
      return { step: t.game.voyageEnd, title: t.game.matchOver, icon: 'trophy', tone: 'waiting' };
    }
    if (gameState.phase === 'MOVE_ROBBER' && discardNames.length > 0) {
      return viewerOwes !== undefined
        ? { step: t.game.seven, title: t.game.discard(viewerOwes), hint: t.game.discardHint, icon: 'discard', tone: 'alert' }
        : { step: t.game.seven, title: t.game.waitDiscards, hint: discardNames.join(', '), icon: 'hourglass', tone: 'waiting' };
    }
    if (gameState.phase === 'CHOOSE_RESOURCE') {
      return isletChoices[hudPlayer.id] !== undefined
        ? { step: t.game.islet, title: t.game.chooseResource, icon: 'hand', tone: 'mine' }
        : {
            step: t.game.islet,
            title: t.game.waitChoice,
            hint: gameState.players
              .filter((p) => isletChoices[p.id] !== undefined)
              .map((p) => p.name.replace(' (IA)', ''))
              .join(', '),
            icon: 'hourglass',
            tone: 'waiting',
          };
    }
    if (!isMyTurn) {
      const shortName = activePlayer.name.replace(' (IA)', '');
      return {
        step: isSpecialBuild ? t.game.specialBuild : phaseLabel,
        title: isSpecialBuild ? t.game.builds(shortName) : t.game.turnOf(shortName),
        hint: activePlayer.isBot ? t.game.aiThinking : undefined,
        icon: 'hourglass',
        tone: 'waiting',
      };
    }
    if (isSetupPhase) {
      return gameState.setupStep === 'SETTLEMENT'
        ? { step: t.game.deploy(phaseLabel), title: t.game.foundPort, hint: isArchipelago ? t.game.foundPortSea : t.game.foundPortHint, icon: 'port', tone: 'mine' }
        : { step: t.game.deploy(phaseLabel), title: t.game.layRoute, hint: t.game.layRouteHint, icon: 'road', tone: 'mine' };
    }
    if (gameState.phase === 'ROLL_DICE') {
      return {
        step: phaseLabel,
        title: t.game.rollDice,
        hint: getPlayableManeuverCards(gameState).some((c) => c.type === 'knight')
          ? t.game.lookoutFirst
          : undefined,
        icon: 'dice',
        tone: 'mine',
      };
    }
    if (gameState.phase === 'MOVE_ROBBER') {
      const hasFortress = Object.values(gameState.buildings).some((b) => b.enclave === 'fortress');
      return gameState.pendingStealVictimIds.length > 0
        ? { step: t.game.corsair, title: t.game.chooseRob, icon: 'corsair', tone: 'alert' }
        : isArchipelago
          ? {
              step: t.game.corsair,
              title: isPirateChosen ? t.game.movePirate : t.game.moveLand,
              hint: hasFortress
                ? t.game.fortresses
                : isPirateChosen
                ? t.game.pirateHint
                : t.game.landHint,
              icon: isPirateChosen ? 'ship' : 'corsair',
              tone: 'alert',
            }
          : { step: t.game.corsair, title: t.game.moveThief, hint: hasFortress ? t.game.fortresses : t.game.thiefHint, icon: 'corsair', tone: 'alert' };
    }
    if (gameState.freeRoadsRemaining > 0) {
      return {
        step: t.game.routeBuildingStep,
        title: t.game.freeRoutes(gameState.freeRoadsRemaining),
        hint: isArchipelago ? t.game.routesOrShips : undefined,
        icon: effectiveBuildMode === 'ship' ? 'ship' : 'road',
        tone: 'mine',
      };
    }
    if (buildMode) {
      return {
        step: t.game.building,
        title: t.game.place(BUILD_ACTIONS.find(({ id }) => id === buildMode)?.shortLabel.toLowerCase() ?? ''),
        hint: coarse ? t.game.tapConfirm : t.game.clickSpot,
        icon: PIECE_ICONS[buildMode],
        tone: 'mine',
      };
    }
    if (isSpecialBuild) {
      return {
        step: t.game.specialBuild,
        title: t.game.buildOrPass,
        hint: t.game.canBuyCards,
        icon: 'anchor',
        tone: 'mine',
      };
    }
    if (highlightedHexIds.length > 0 && gameState.lastRoll) {
      return {
        step: phaseLabel,
        title: t.game.rolled(gameState.lastRoll.total),
        hint:
          payingHexCount === 0
            ? t.game.nobodyThere
            : `${payingHexCount} ${payingHexCount === 1 ? t.game.oneProduces : t.game.produce}`,
        icon: 'dice',
        tone: 'mine',
      };
    }
    return {
      step: phaseLabel,
      title: t.game.buildOrTrade,
      hint: t.game.tapBoard,
      icon: 'anchor',
      tone: 'mine',
    };
  })();

  const discardingPlayer = isOnline
    ? viewerOwes !== undefined
      ? hudPlayer
      : null
    : (gameState.players.find((p) => !p.isBot && pendingDiscards[p.id] !== undefined) ?? null);

  const choosingPlayer = isOnline
    ? isletChoices[hudPlayer.id] !== undefined
      ? hudPlayer
      : null
    : (gameState.players.find((p) => !p.isBot && isletChoices[p.id] !== undefined) ?? null);

  const routeLengths = getLongestRoadLengths(gameState);
  const viewerPieces = getPlayerPieceCounts(gameState, hudPlayer.id);
  const remainingByAction: Readonly<Record<Exclude<BuildMode, null>, number>> = {
    road: viewerPieces.roadsLeft,
    ship: viewerPieces.shipsLeft,
    settlement: viewerPieces.settlementsLeft,
    city: viewerPieces.citiesLeft,
  };
  const quickTrades =
    isMyTurn && gameState.phase === 'MAIN_ACTION' && gameState.activeTradeOffer === null
      ? getQuickTrades(gameState, hudPlayer, 2)
      : [];

  // Soft 3D tilt of the hovered/touched card in the fan (no React re-render).
  const handleFanPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('.game-card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    card.style.setProperty('--tilt-x', `${(-py * 14).toFixed(2)}deg`);
    card.style.setProperty('--tilt-y', `${(px * 16).toFixed(2)}deg`);
  };
  const resetFanTilt = (event: React.PointerEvent<HTMLDivElement>) => {
    for (const card of Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.game-card'))) {
      card.style.removeProperty('--tilt-x');
      card.style.removeProperty('--tilt-y');
    }
  };

  const isBuildDisabled = (id: Exclude<BuildMode, null>) => {
    if (!isMyTurn || !isBuildPhase(gameState.phase)) {
      return true;
    }
    // Free routes only leave open whether they are roads or ships
    if (gameState.freeRoadsRemaining > 0 && (!isArchipelago || (id !== 'road' && id !== 'ship'))) {
      return true;
    }
    if (id === 'road') return legalRoadEdgesCount === 0;
    if (id === 'ship') return legalShipEdgesCount === 0;
    if (id === 'settlement') return legalSettlementVerticesCount === 0;
    return legalCityVerticesCount === 0;
  };

  const tradeRatios = getPlayerTradeRatios(gameState, hudPlayer.id);
  const canTradeWithBankOrTide =
    getTradeableBankResources(hudPlayer.resources, tradeRatios).length > 0 ||
    hudPlayer.tideTokens >= TIDE_TRADE_COST;

  return (
    <div className="game-shell" data-guide-focus={tutorialHint?.focus}>
      {/* Compact Top Bar */}
      <header className="top-bar">
        <div className="top-player-group">
          <div
            className="player-pill"
            aria-label={t.game.activeNavigator(showName(activePlayer.name))}
          >
            <span
              className="player-dot"
              style={{ backgroundColor: activePlayer.color }}
              aria-hidden="true"
            />
            <div className="player-meta">
              <span className="player-turn-tag">
                {phaseLabel}
                {isOnline && mp.room ? ` · ${mp.room.code}` : ''}
              </span>
              <strong className="player-name">{showName(activePlayer.name)}</strong>
            </div>
          </div>

          <button
            type="button"
            className="captain-hud-pill"
            style={{ borderColor: hudCaptain.accentColor, color: hudCaptain.accentColor }}
            aria-haspopup="dialog"
            aria-label={t.game.yourCaptain(hudCaptain.name)}
            onClick={() => {
              playCardFlip();
              setIsCaptainInfoOpen(true);
            }}
            title={`${hudCaptain.name}: ${hudCaptain.description}`}
          >
            <CaptainEmblem captainId={hudPlayer.captainId} size={18} />
            <strong style={{ color: hudCaptain.accentColor }}>
              {withoutArticle(hudCaptain.name)}
            </strong>
            <span className="captain-hud-badge">{hudCaptain.shortBadge}</span>
          </button>
        </div>

        <div className="top-badges-group">
          <div
            className="vp-pill"
            aria-label={t.game.sidePoints(sidePoints, gameState.victoryTarget, hudPlayer.teamId ? t.game.teamShare : '')}
          >
            <span className="vp-value">{sidePoints}</span>
            <span className="vp-sep">/</span>
            <span className="vp-target">{t.game.targetPoints(gameState.victoryTarget)}</span>
          </div>

          {tide && (
            <TideIndicator
              tide={tide}
              onOpen={() => {
                playUiTap();
                setIsTideOpen(true);
              }}
            />
          )}

          <div
            className={`tide-pill ${
              hudPlayer.tideTokens >= TIDE_TRADE_COST ? 'is-ready' : ''
            }`}
            title={t.game.tideTokens(hudPlayer.tideTokens)}
          >
            <GameIcon name="token" size={14} />
            <span className="tide-pill-label">{t.game.tokens}</span>
            <strong>{hudPlayer.tideTokens}</strong>
          </div>
        </div>

        <div className="top-actions">
          <SoundToggle isMuted={isMuted} onToggle={toggleMute} />

          <button
            type="button"
            className={`top-btn ${isCardsOpen ? 'is-active' : ''}`}
            onClick={() => {
              setIsLogOpen(false);
              setIsCardsOpen((prev) => !prev);
            }}
            aria-expanded={isCardsOpen}
            aria-label={t.game.cardsLabel}
            title={t.game.cardsTitle}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="6" y="4" width="12" height="16" rx="2" />
              <path d="M9 8h6" />
              <path d="M9 12h6" />
            </svg>
            <span className="top-btn-label">{t.game.cards}</span>
          </button>

          <button
            type="button"
            className={`top-btn ${isLogOpen ? 'is-active' : ''}`}
            onClick={() => {
              setIsCardsOpen(false);
              setIsLogOpen((prev) => !prev);
            }}
            aria-expanded={isLogOpen}
            aria-label={t.game.logLabel}
            title={t.game.log}
          >
            <GameIcon name="scroll" size={17} />
            <span className="top-btn-label">{t.game.log}</span>
          </button>

          <button
            type="button"
            className="top-btn top-btn-map"
            onClick={() => {
              if (isOnline) {
                if (gameState.phase === 'GAME_OVER') {
                  mp.leaveRoom();
                } else {
                  setIsLeaveConfirmOpen(true);
                }
              } else if (campaign) {
                exitLocalGame();
              } else {
                handleRegenerateMap();
              }
            }}
            aria-label={isOnline ? t.game.leaveRoom : campaign ? t.game.leaveChapter : t.game.newMapLabel}
            title={isOnline || campaign ? t.game.leave : t.game.newMap}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
              <path d="M21 3v5h-5" />
              <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
              <path d="M8 16H3v5" />
            </svg>
            <span className="top-btn-label">{isOnline || campaign ? t.game.leave : t.game.map}</span>
          </button>
        </div>
      </header>

      <ScoreBoard
        state={gameState}
        viewerId={hudPlayer.id}
        routeLengths={routeLengths}
        awayIds={isOnline ? awayIds : undefined}
      />
      {isOnline &&
        mp.reactions.map((reaction) => {
          const sender = gameState.players.find((p) => p.id === reaction.playerId);
          return sender ? (
            <ReactionBubble
              key={reaction.key}
              playerId={sender.id}
              playerName={showName(sender.name)}
              reactionId={reaction.reactionId}
              color={sender.color}
            />
          ) : null;
        })}

      {tutorialHint && tutorial && (
        <TutorialCoach
          hint={tutorialHint}
          onContinue={() => setTutorial({ ...tutorial, isDismissed: true })}
          onExit={exitLocalGame}
        />
      )}

      {/* Central ~70% Board Stage */}
      <main className="board-stage" aria-label={t.game.boardLabel}>
        <HexBoard
          board={gameState.board}
          highlightedHexIds={highlightedHexIds}
          highlightPulseKey={highlightPulseKey}
          buildMode={effectiveBuildMode}
          legalVertexIds={legalVertexIds}
          legalEdgeIds={legalEdgeIds}
          legalHexIds={legalHexIds}
          roads={boardRoads}
          ships={boardShips}
          settlements={boardSettlements}
          getYield={(hexId, vertexId) => {
            const building = gameState.buildings[vertexId];
            return building
              ? getProductionYield(gameState, gameState.board.hexesById[hexId], building)
              : 0;
          }}
          viewerPlayerId={hudPlayer.id}
          discovery={gameState.lastDiscovery}
          isVolcanicFever={tide?.current === 'volcanic_fever'}
          onOpenAmbience={openAmbience}
          guide={pendingPlacement ? null : tutorialHint?.target}
          ghost={pendingPlacement}
          ghostColor={isMyTurn ? hudPlayer.color : undefined}
          onSelectElement={handleBoardSelect}
        />

        <div className="board-overlay-top">
          <DiceRoller
            roll={diceRollView}
            isRolling={isRollingDice}
            canRoll={isMyTurn && gameState.phase === 'ROLL_DICE' && !isRollingDice}
            onRoll={handleRollDice}
          />

          <div className="overlay-pills-col">
            <PhaseBar info={phaseInfo}>
              {isChoosingCorsair && (
                <span className="cartographer-choice" role="group" aria-label={t.game.whichCorsair}>
                  {[false, true].map((isPirate) => (
                    <button
                      key={isPirate ? 'pirate' : 'robber'}
                      type="button"
                      className={`kind-pill ${isPirateChosen === isPirate ? 'is-active' : ''}`}
                      aria-pressed={isPirateChosen === isPirate}
                      onClick={() => {
                        playUiTap();
                        setIsPirateChosen(isPirate);
                      }}
                    >
                      {isPirate ? t.game.pirate : t.game.land}
                    </button>
                  ))}
                </span>
              )}
              {isMyTurn &&
                isBuildPhase(gameState.phase) &&
                buildMode === 'road' &&
                cartographerOptions.length === 2 &&
                gameState.freeRoadsRemaining === 0 && (
                  <span className="cartographer-choice">
                    <button
                      type="button"
                      className={`kind-pill ${cartographerWaive === 'wood' ? 'is-active' : ''}`}
                      onClick={() => setCartographerWaive('wood')}
                    >
                      {t.game.saveTeak}
                    </button>
                    <button
                      type="button"
                      className={`kind-pill ${cartographerWaive === 'brick' ? 'is-active' : ''}`}
                      onClick={() => setCartographerWaive('brick')}
                    >
                      {t.game.saveStone}
                    </button>
                  </span>
                )}
              {isMyTurn &&
                isBuildPhase(gameState.phase) &&
                buildMode &&
                gameState.freeRoadsRemaining === 0 && (
                  <button
                    type="button"
                    className="pill-cancel-btn"
                    onClick={() => {
                      setBuildMode(null);
                      setPendingPlacement(null);
                    }}
                  >
                    {t.game.cancel}
                  </button>
                )}
            </PhaseBar>
            {isOnline && mp.connected && mp.turnDeadlineAt !== null && (
              <TurnClock deadlineAt={mp.turnDeadlineAt} />
            )}
          </div>
        </div>

        {botActivity && (
          <BotActivityPill key={botActivity.id} activity={botActivity} onDone={clearBotActivity} />
        )}

        {/* Ghost-piece confirmation (touch) */}
        {pendingPlacement && isMyTurn && !needsEnclave(pendingPlacement) && (
          <div className="placement-confirm" role="group" aria-label={t.game.confirmBuild}>
            <span className="placement-confirm-label">
              <GameIcon
                name={PIECE_ICONS[pendingPlacement.piece]}
                size={16}
              />
              {t.game.here(PIECE_LABELS[pendingPlacement.piece])}
            </span>
            <button
              type="button"
              className="placement-confirm-btn"
              onClick={() => commitPlacement(pendingPlacement)}
            >
              {t.game.confirm}
            </button>
            <button
              type="button"
              className="placement-cancel-btn"
              onClick={() => setPendingPlacement(null)}
              aria-label={t.game.cancelPlacement}
            >
              <GameIcon name="close" size={16} />
            </button>
          </div>
        )}

        {!isLogOpen && !pendingPlacement && (
          <LogTicker
            logs={gameState.logs}
            onOpen={() => {
              setIsCardsOpen(false);
              setIsLogOpen(true);
            }}
          />
        )}

        {/* Incoming Player-to-Player Trade Floating Card */}
        {gameState.activeTradeOffer && (
          <IncomingTradeCard
            state={gameState}
            offer={gameState.activeTradeOffer}
            isOnline={isOnline}
            onlineViewerId={mp.playerId}
            onAccept={(responderId, offerId) =>
              dispatchGameAction({ type: TRADE_ACTION_TYPES.ACCEPT, offerId }, responderId)
            }
            onReject={(responderId, offerId) =>
              dispatchGameAction({ type: TRADE_ACTION_TYPES.REJECT, offerId }, responderId)
            }
            onConfirm={(withPlayerId, offerId) =>
              dispatchGameAction({ type: TRADE_ACTION_TYPES.CONFIRM, withPlayerId, offerId })
            }
            onStartCounter={(offer: TradeOffer, responderId: string) => {
              setCounterPrefill({
                responderId,
                toPlayerId: offer.fromPlayerId,
                offerId: offer.id,
                offering: offer.requesting,
                requesting: offer.offering,
              });
              setIsTradeOpen(true);
            }}
          />
        )}

        {/* Parchment log */}
        {isLogOpen && (
          <LazyPanel>
            <VoyageLog logs={gameState.logs} onClose={closeLog} />
          </LazyPanel>
        )}
      </main>

      {/* Bottom Player HUD with Fanned Physical Cards */}
      <footer className="player-hud" aria-label={t.game.hudLabel}>
        <div className="hud-inner">
          <div
            className="card-fan"
            role="region"
            aria-label={t.game.handLabel}
            onPointerMove={handleFanPointerMove}
            onPointerLeave={resetFanTilt}
          >
            {RESOURCE_ORDER.map((res, idx) => {
              const fan = FAN_LAYOUT[idx];
              const isSelected = elevatedCard === res;
              return (
                <GameCard
                  key={res}
                  variant="resource"
                  resource={res}
                  count={hudPlayer.resources[res]}
                  size="fan"
                  isActive={isSelected}
                  className={`hud-card-${res}`}
                  style={
                    {
                      '--fan-rotate': `${fan.rotateDeg}deg`,
                      '--fan-y': `${fan.offsetY}px`,
                    } as React.CSSProperties
                  }
                  onClick={() => {
                    playCardFlip();
                    setElevatedCard((prev) => (prev === res ? null : res));
                  }}
                />
              );
            })}
          </div>

          <div
            className={`quick-actions ${isArchipelago ? 'has-ships' : ''}`}
            role="group"
            aria-label={t.game.quickActions}
          >
            {BUILD_ACTIONS.filter((action) => isArchipelago || action.id !== 'ship').map((action) => {
              const disabled = isBuildDisabled(action.id);
              const armedMode =
                isArchipelago && gameState.freeRoadsRemaining > 0 ? effectiveBuildMode : buildMode;
              const isSelected = armedMode === action.id;
              const displayedCost = costByAction[action.id] ?? action.cost;

              return (
                <button
                  key={action.id}
                  type="button"
                  data-action={action.id}
                  className={`action-btn ${isSelected ? 'is-selected' : ''} ${
                    disabled ? 'is-disabled' : ''
                  }`}
                  disabled={disabled}
                  onClick={() => {
                    playUiTap();
                    setPendingPlacement(null);
                    setBuildMode((prev) => (prev === action.id ? null : action.id));
                  }}
                  title={action.label}
                >
                  <span className="action-title">
                    {action.shortLabel}
                    <span
                      className={`action-stock ${remainingByAction[action.id] === 0 ? 'is-empty' : ''}`}
                      title={t.game.inReserve(remainingByAction[action.id])}
                    >
                      ×{remainingByAction[action.id]}
                    </span>
                  </span>
                  <span className="action-cost">
                    {(Object.keys(displayedCost) as ResourceType[]).map((res) => {
                      const amount = displayedCost[res] ?? 0;
                      const enough = hudPlayer.resources[res] >= amount;
                      return (
                        <span
                          key={res}
                          className={`cost-chip ${enough ? 'is-met' : 'is-missing'}`}
                        >
                          <ResourceIcon resource={res} size={13} />
                          <span>{amount}</span>
                        </span>
                      );
                    })}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              className={`action-btn ${!canOpenTradeModal ? 'is-disabled' : ''}`}
              disabled={!canOpenTradeModal}
              onClick={() => {
                setBuildMode(null);
                setCounterPrefill(null);
                setIsTradeOpen(true);
              }}
              title={t.game.tradeTitle}
            >
              <span className="action-title">{t.game.trade}</span>
              <span className="action-cost">
                <span
                  className={`cost-chip ${
                    canOpenTradeModal &&
                    (getTotalResourceCards(hudPlayer.resources) > 0 ||
                      canTradeWithBankOrTide)
                      ? 'is-met'
                      : 'is-missing'
                  }`}
                >
                  {t.game.twoTaps}
                </span>
              </span>
            </button>
          </div>

          {quickTrades.length > 0 && (
            <div className="quick-trades" role="group" aria-label={t.game.quickTrades}>
              {quickTrades.map((qt) => (
                <button
                  key={`${qt.give}>${qt.receive}`}
                  type="button"
                  className="quick-trade-btn"
                  onClick={() =>
                    dispatchGameAction({
                      type: 'trade_bank',
                      giveResource: qt.give,
                      receiveResource: qt.receive,
                    })
                  }
                  title={t.game.quickTrade(qt.ratio, qt.goalLabel)}
                >
                  <GameIcon name="trade" size={13} />
                  <span>{qt.ratio}</span>
                  <ResourceIcon resource={qt.give} size={13} />
                  <span className="quick-trade-arrow">→</span>
                  <span>1</span>
                  <ResourceIcon resource={qt.receive} size={13} />
                  <small>{qt.goalLabel}</small>
                </button>
              ))}
            </div>
          )}

          <div className="primary-cta-wrap">
            {isOnline && gameState.phase !== 'GAME_OVER' && (
              <ReactionPicker disabled={!mp.connected} onSend={mp.sendReaction} />
            )}
            {!isMyTurn ? (
              <button
                type="button"
                className="primary-cta-btn cta-waiting"
                disabled
              >
                {activePlayer.isBot
                  ? t.game.thinking(showName(activePlayer.name))
                  : isSpecialBuild
                    ? t.game.builds(showName(activePlayer.name))
                    : t.game.turnOf(showName(activePlayer.name))}
              </button>
            ) : gameState.phase === 'ROLL_DICE' || isRollingDice ? (
              <button
                type="button"
                className="primary-cta-btn cta-roll"
                disabled={isRollingDice}
                onClick={handleRollDice}
              >
                {isRollingDice ? t.game.rolling : t.game.roll}
              </button>
            ) : isBuildPhase(gameState.phase) ? (
              <button
                key={gameState.phase}
                type="button"
                className="primary-cta-btn cta-end-turn"
                onClick={handleEndTurn}
              >
                {isSpecialBuild ? t.game.pass : t.game.endTurn}
              </button>
            ) : (
              <button
                type="button"
                className="primary-cta-btn cta-waiting"
                disabled
              >
                {gameState.phase === 'MOVE_ROBBER'
                  ? discardNames.length > 0
                    ? t.game.waitDiscards
                    : t.game.moveCorsair
                  : gameState.phase === 'CHOOSE_RESOURCE'
                    ? t.game.waitChoice
                  : gameState.phase === 'GAME_OVER'
                    ? t.game.matchOver
                    : gameState.setupStep === 'SETTLEMENT'
                      ? t.game.setupPort
                      : t.game.setupRoute}
              </button>
            )}
          </div>
        </div>
      </footer>

      {pendingPlacement && isMyTurn && needsEnclave(pendingPlacement) && (
        <EnclavePicker
          state={gameState}
          vertexId={pendingPlacement.id}
          color={hudPlayer.color}
          onChoose={(enclave) => commitPlacement(pendingPlacement, enclave)}
          onCancel={() => {
            setPendingPlacement(null);
            setBuildMode(null);
          }}
        />
      )}

      {/* Modals */}
      {tide && isTideOpen && (
        <TideSheet tide={tide} tideTurns={getTideTurns(gameState)} onClose={() => setIsTideOpen(false)} />
      )}
      {isAmbienceOpen && (
        <LazyPanel>
          <AmbienceSheet onClose={() => setIsAmbienceOpen(false)} />
        </LazyPanel>
      )}

      {isCaptainInfoOpen && (
        <div className="modal-backdrop" onClick={() => setIsCaptainInfoOpen(false)}>
          <div
            className="captain-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t.game.captainOf(showName(hudPlayer.name))}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="captain-sheet-sway">
              <div>
                <GameCard variant="captain" captainId={hudPlayer.captainId} size="xl" />
              </div>
            </div>
            <p className="captain-sheet-status">
              {(hudPlayer.captainId === 'cartographer' && hudPlayer.captainRoadDiscountUsed) ||
              (hudPlayer.captainId === 'forger' && hudPlayer.captainCityDiscountUsed)
                ? t.game.usedMatch
                : hudPlayer.captainId === 'shipowner' &&
                    hudPlayer.captainUsedOnTurn === gameState.turnSequence
                  ? t.game.usedTurn
                  : t.game.available}
            </p>
            <button
              type="button"
              className="top-btn captain-sheet-close"
              autoFocus
              onClick={() => setIsCaptainInfoOpen(false)}
            >
              {t.game.close}
            </button>
          </div>
        </div>
      )}

      {isCardsOpen && (
        <CardAndManeuverModal
          state={gameState}
          viewerPlayer={hudPlayer}
          isMyTurn={isMyTurn}
          onBuyManeuver={() => dispatchGameAction({ type: 'buy_maneuver' })}
          onPlayManeuver={(card, options) =>
            dispatchGameAction({
              type: 'play_maneuver',
              cardId: card.id,
              resources: options?.resources,
              resource: options?.resource,
            })
          }
          onClose={() => setIsCardsOpen(false)}
        />
      )}

      {isTradeOpen &&
        gameState.phase === 'MAIN_ACTION' &&
        (counterPrefill || isMyTurn) && (
          <TradeModal
            state={gameState}
            player={
              counterPrefill
                ? (gameState.players.find((p) => p.id === counterPrefill.responderId) ??
                  hudPlayer)
                : hudPlayer
            }
            counterPrefill={counterPrefill}
            onClose={() => {
              setIsTradeOpen(false);
              setCounterPrefill(null);
            }}
            onProposePlayerTrade={(toPlayerId, offering, requesting) => {
              dispatchGameAction({
                type: TRADE_ACTION_TYPES.PROPOSE,
                toPlayerId,
                offering,
                requesting,
              });
              setIsTradeOpen(false);
            }}
            onSubmitCounterTrade={(responderId, offering, requesting) => {
              dispatchGameAction(
                {
                  type: TRADE_ACTION_TYPES.COUNTER,
                  offerId: counterPrefill?.offerId,
                  offering,
                  requesting,
                },
                responderId,
              );
              setIsTradeOpen(false);
              setCounterPrefill(null);
            }}
            onTradeBank={(give, receive) => {
              dispatchGameAction({
                type: 'trade_bank',
                giveResource: give,
                receiveResource: receive,
              });
              setIsTradeOpen(false);
            }}
            onRedeemTide={(receive) => {
              dispatchGameAction({
                type: 'redeem_tide',
                receiveResource: receive,
              });
              setIsTradeOpen(false);
            }}
          />
        )}

      {isMyTurn &&
        gameState.phase === 'MOVE_ROBBER' &&
        gameState.pendingStealVictimIds.length > 0 && (
          <RobberStealModal
            state={gameState}
            activePlayer={activePlayer}
            onSelectVictim={(victimId, chosenResource) =>
              dispatchGameAction({
                type: 'steal_from_victim',
                victimId,
                chosenResource,
              })
            }
          />
        )}

      {discardingPlayer && gameState.phase === 'MOVE_ROBBER' && (
        <DiscardModal
          key={`${discardingPlayer.id}:${gameState.lastRoll?.rollId ?? 0}`}
          state={gameState}
          player={discardingPlayer}
          owed={pendingDiscards[discardingPlayer.id]}
          onConfirm={(discard) =>
            dispatchGameAction(
              { type: 'discard_resources', discard },
              discardingPlayer.id,
            )
          }
        />
      )}

      {choosingPlayer && gameState.phase === 'CHOOSE_RESOURCE' && (
        <IsletChoiceModal
          player={choosingPlayer}
          owed={isletChoices[choosingPlayer.id]}
          onChoose={(resource) =>
            dispatchGameAction({ type: 'choose_islet_resource', resource }, choosingPlayer.id)
          }
        />
      )}

      {stealFx && (
        <StealFx
          stealId={stealFx.id}
          thiefId={stealFx.thiefId}
          victimId={stealFx.victimId}
          resource={stealFx.resource}
        />
      )}

      {playedCard && <CardReveal key={playedCard.id} card={playedCard} onDone={clearPlayedCard} />}

      <EventToasts toasts={toasts} onDismiss={dismissToast} />

      {isLeaveConfirmOpen && isOnline && (
        <div className="modal-backdrop" onClick={() => setIsLeaveConfirmOpen(false)}>
          <div
            className="modal-card leave-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-confirm-title"
            aria-describedby="leave-confirm-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="leave-confirm-title">{t.game.leaveMatchTitle}</h2>
            </div>
            <p className="modal-desc" id="leave-confirm-desc">
              {t.game.leaveMatchBody}
            </p>
            <div className="leave-confirm-actions">
              <button
                type="button"
                className="primary-cta-btn cta-roll"
                autoFocus
                onClick={() => setIsLeaveConfirmOpen(false)}
              >
                {t.game.leaveMatchCancel}
              </button>
              <button
                type="button"
                className="top-btn leave-confirm-exit"
                onClick={() => {
                  setIsLeaveConfirmOpen(false);
                  clearTimers();
                  mp.leaveMatch();
                }}
              >
                {t.game.leaveMatchConfirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {gameState.phase === 'GAME_OVER' && (
        <LazyPanel>
          <VictoryModal
            state={gameState}
            isOnline={isOnline}
            chapter={chapterOutcome}
            onNextChapter={() => {
              const next = campaign && getNextChapter(campaign.chapterId);
              if (next) startChapter(next.id, campaign.captainId);
            }}
            onPlayAgainSamePlayers={handleRegenerateMap}
            onChangePlayers={() => {
              if (isOnline) {
                clearTimers();
                mp.leaveRoom();
              } else {
                exitLocalGame();
              }
            }}
          />
        </LazyPanel>
      )}
    </div>
  );
}

export default App;
