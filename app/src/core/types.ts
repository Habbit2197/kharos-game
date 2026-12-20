/**
 * Core domain types for the hexagonal Catan-style board and game engine.
 * Pure TypeScript definitions with zero UI or framework dependencies.
 */

import type { CaptainId } from './captains.ts';

export interface CubeCoord {
  readonly q: number;
  readonly r: number;
  readonly s: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export type ResourceType = 'wood' | 'sheep' | 'wheat' | 'brick' | 'ore';

export type TerrainType = ResourceType | 'desert';

export interface HexTile {
  readonly id: string;
  readonly coord: CubeCoord;
  readonly terrain: TerrainType;
  readonly numberToken: number | null;
  readonly hasRobber: boolean;
  /**
   * Fog of the high seas: nobody has explored this tile yet. The engine keeps its real
   * terrain; `filterStateForPlayer` masks it as a desert without a token.
   */
  readonly isHidden?: boolean;
  /** Open water: plays exactly like a desert. */
  readonly isSea?: boolean;
  /** Pays double: the central volcano of 'obsidian_isle'. */
  readonly isRich?: boolean;
  /**
   * «Rutas y Corsarios»: its number gives one resource of the owner's choice per building.
   * The terrain is 'desert', so that it never counts as a fixed resource.
   */
  readonly isObsidianIslet?: boolean;
  /** 6 corner vertex IDs in clockwise order starting from top (-90 deg). */
  readonly vertexIds: readonly string[];
  /** 6 boundary edge IDs in clockwise order starting from top-right edge. */
  readonly edgeIds: readonly string[];
}

export interface Vertex {
  readonly id: string;
  /**
   * Exact integer lattice coordinates for pointy-top hex vertices:
   * x = size * (sqrt(3) / 2) * u, y = size * 0.5 * v
   */
  readonly u: number;
  readonly v: number;
  readonly adjacentHexIds: readonly string[];
  readonly adjacentVertexIds: readonly string[];
  readonly adjacentEdgeIds: readonly string[];
}

export interface Edge {
  readonly id: string;
  /** Canonical ordered pair of endpoint vertex IDs. */
  readonly vertexIds: readonly [string, string];
  readonly adjacentHexIds: readonly string[];
}

export interface Port {
  readonly id: string;
  readonly edgeId: string;
  readonly vertexIds: readonly [string, string];
  readonly ratio: 2 | 3;
  readonly resource: ResourceType | null;
}

/**
 * 'balanced' keeps 6/8 tokens on non-adjacent hexes; 'random' places them freely.
 * 'fog' is a balanced map whose outer ring starts hidden; 'obsidian_isle' has a rich
 * central volcano behind a ring of water and reefs.
 */
export type MapMode = 'random' | 'balanced' | 'fog' | 'obsidian_isle';

export interface GameBoard {
  readonly radius: number;
  readonly hexes: readonly HexTile[];
  readonly vertices: readonly Vertex[];
  readonly edges: readonly Edge[];
  readonly ports: readonly Port[];
  readonly hexesById: Readonly<Record<string, HexTile>>;
  readonly verticesById: Readonly<Record<string, Vertex>>;
  readonly edgesById: Readonly<Record<string, Edge>>;
  readonly robberHexId: string;
  /** How the number tokens were laid out. Optional for backwards compatibility. */
  readonly mapMode?: MapMode;
  /** «Rutas y Corsarios»: islands split by navigable water, with ships and a corsair ship. */
  readonly isArchipelago?: boolean;
  /** Water tile held by the Buque Corsario: no ship can be built on its edges. */
  readonly pirateHexId?: string;
}

/** Seat colours in joining order; the last two arrive with «Gran Flota» (5-6 players). */
export const PLAYER_COLORS = {
  red: '#ef4444',
  blue: '#3b82f6',
  amber: '#f59e0b',
  green: '#10b981',
  purple: '#a259e6',
  copper: '#a9592b',
} as const;

/** 'standard' has 19 tiles; 'large' is the 30-tile map of «Gran Flota». */
export type BoardSize = 'standard' | 'large';

export type GamePhase =
  | 'SETUP_ROUND_1'
  | 'SETUP_ROUND_2'
  | 'ROLL_DICE'
  | 'MOVE_ROBBER'
  /** «Rutas y Corsarios»: the owners listed in `pendingIsletChoices` pick their resource. */
  | 'CHOOSE_RESOURCE'
  | 'MAIN_ACTION'
  /** 5-6 players only: between turns, each rival may build or buy a card. */
  | 'SPECIAL_BUILD'
  | 'GAME_OVER';

export type SetupStep = 'SETTLEMENT' | 'ROAD';

export type BuildingType = 'settlement' | 'city';

/** «Islas de Obsidiana»: Lonja Mercante, Fortaleza Costera and Astillero. */
export type EnclaveType = 'market' | 'fortress' | 'shipyard' | 'smugglers';

export interface Building {
  readonly ownerId: string;
  readonly type: BuildingType;
  /** Trade of a citadel. Absent in ports and in «Travesía Clásica». */
  readonly enclave?: EnclaveType;
}

/** 'obsidian' specialises citadels and brings tides; 'classic' plays without either. */
export type Ruleset = 'obsidian' | 'classic';

/** Aguas Calmas, Vientos Alisios, Fiebre Volcánica and Bloqueo de Corsarios. */
export type TideId = 'calm' | 'trade_winds' | 'volcanic_fever' | 'blockade';

export type ResourceHand = Readonly<Record<ResourceType, number>>;

export type ManeuverCardType =
  | 'knight'
  | 'victory_point'
  | 'road_building'
  | 'year_of_plenty'
  | 'monopoly'
  /** Marea Viva: 1 Tide Token for each coastal Aldea or Ciudadela, up to 3. */
  | 'living_tide'
  /** Filón de Obsidiana: one volcano of the player produces for them alone. */
  | 'obsidian_vein';

export interface ManeuverCard {
  readonly id: string;
  readonly type: ManeuverCardType;
  /** Monotonic turn sequence index in which the card was bought. */
  readonly boughtOnTurn: number;
  readonly played: boolean;
}

/** AI strength: Aprendiz, Navegante, Gran Estratega. */
export type BotLevel = 'apprentice' | 'navigator' | 'strategist';

/** «Alianzas»: Equipo Ámbar and Equipo Obsidiana. */
export type TeamId = 'amber' | 'obsidian';

export interface PlayerConfig {
  readonly id?: string;
  readonly name: string;
  readonly color: string;
  readonly isBot?: boolean;
  readonly botLevel?: BotLevel;
  readonly captainId?: CaptainId;
  /** «Alianzas» only: every player has one, or none has. */
  readonly teamId?: TeamId;
}

export interface PlayerStats {
  readonly roadsBuilt: number;
  /** Only counted in «Rutas y Corsarios». */
  readonly shipsBuilt?: number;
  /** Resources chosen at the Islotes de Obsidiana. Absent until the first one. */
  readonly isletGoods?: number;
  readonly settlementsBuilt: number;
  readonly citiesBuilt: number;
  readonly resourcesCollected: number;
  readonly tradesMade: number;
  readonly robberSteals: number;
  readonly maneuversBought: number;
  readonly maneuversPlayed: number;
  readonly tideTradesMade: number;
  /** Subset of tradesMade closed with another navigator (each one counts for both sides). */
  readonly playerTradesMade?: number;
  /** Subset of tradesMade with the bank that a harbour made cheaper. */
  readonly portTradesMade?: number;
}

export interface PlayerState {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly isBot: boolean;
  /** Only meaningful for bots; absent means 'navigator'. */
  readonly botLevel?: BotLevel;
  /** Set in «Alianzas» matches. */
  readonly teamId?: TeamId;
  readonly captainId: CaptainId;
  readonly captainRoadDiscountUsed: boolean;
  readonly captainCityDiscountUsed: boolean;
  /** Turn sequence in which a once-per-turn captain ability was last used. */
  readonly captainUsedOnTurn?: number;
  /** How many times it was used in that turn; absent means once. */
  readonly captainUsesOnTurn?: number;
  /** Aldeas founded with a Guarida de Contrabandistas, away from the routes of the player. */
  readonly villagesSmuggled?: number;
  readonly resources: ResourceHand;
  readonly tideTokens: number;
  readonly maneuverCards: readonly ManeuverCard[];
  readonly knightsPlayed: number;
  /** Publicly visible victory points (ports, citadels, longest route, largest army). */
  readonly victoryPoints: number;
  readonly stats: PlayerStats;
  /** Populated by multiplayer state filtering when rival hands are masked. */
  readonly publicResourceCount?: number;
  readonly publicManeuverCount?: number;
}

export interface TradeOffer {
  readonly id: string;
  readonly fromPlayerId: string;
  /** null = broadcast to all rivals; string = targeted at one rival */
  readonly toPlayerId: string | null;
  readonly offering: ResourceHand;
  readonly requesting: ResourceHand;
  readonly rejectedByPlayerIds: readonly string[];
  /** Rivals willing to take an open offer; its proposer picks one to close the deal. */
  readonly acceptedByPlayerIds?: readonly string[];
  readonly isCounter: boolean;
  readonly turnOwnerId: string;
}

export interface DiceRoll {
  readonly die1: number;
  readonly die2: number;
  readonly total: number;
  readonly rollId: number;
  readonly producingHexIds: readonly string[];
}

/** Public record of the latest corsair robbery, used by clients to animate the steal. */
export interface StealEvent {
  readonly id: number;
  readonly thiefId: string;
  readonly victimId: string;
  /** Masked to null for viewers other than the thief and the victim. */
  readonly resource: ResourceType | null;
}

/** Public record of the latest cards that a player gave to an ally for nothing. */
export interface GiftEvent {
  readonly id: number;
  readonly fromPlayerId: string;
  readonly toPlayerId: string;
  readonly cards: ResourceHand;
}

/** Public record of the latest captain ability trigger, used for visual feedback. */
export interface CaptainAbilityEvent {
  readonly id: number;
  readonly playerId: string;
  readonly captainId: CaptainId;
  readonly message: string;
}

/** Public record of the latest tiles cleared of fog; each one gave its finder a resource. */
export interface DiscoveryEvent {
  readonly id: number;
  readonly playerId: string;
  readonly hexIds: readonly string[];
}

export interface TurnLogEntry {
  readonly id: number;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly playerId: string;
  readonly playerName: string;
  readonly playerColor: string;
  readonly message: string;
}

/** While it lasts, `activePlayerIndex` points at whoever is building. */
export interface SpecialBuild {
  /** Whose turn has just ended; the next turn belongs to the seat after theirs. */
  readonly turnOwnerId: string;
  /** Rivals still to build, in seat order. Masked to [] for clients: it hints at their hands. */
  readonly waitingPlayerIds: readonly string[];
}

export interface GameState {
  readonly board: GameBoard;
  /** Absent means 'classic'. The tide is not stored: `turnSequence` decides it. */
  readonly ruleset?: Ruleset;
  /** Turns that each tide lasts; 0 leaves the match without tides. Absent means TIDE_TURNS. */
  readonly tideTurns?: number;
  readonly players: readonly PlayerState[];
  readonly activePlayerIndex: number;
  readonly phase: GamePhase;
  readonly setupStep: SetupStep | null;
  readonly setupPendingVertexId: string | null;
  readonly turnNumber: number;
  /** Monotonically increasing turn counter incremented every time endTurn runs. */
  readonly turnSequence: number;
  readonly totalRolls: number;
  readonly lastRoll: DiceRoll | null;
  readonly roads: Readonly<Record<string, string>>;
  /** «Rutas y Corsarios»: edgeId -> owner. An edge holds either a road or a ship. */
  readonly ships?: Readonly<Record<string, string>>;
  readonly buildings: Readonly<Record<string, Building>>;
  readonly pendingStealVictimIds: readonly string[];
  /**
   * After a 7, players holding more than 7 cards owe a discard (playerId -> cards owed).
   * The corsair cannot move until this map is empty. Optional for backwards compatibility.
   */
  readonly pendingDiscards?: Readonly<Record<string, number>>;
  /** Resources still to choose from the Islotes de Obsidiana (playerId -> amount). */
  readonly pendingIsletChoices?: Readonly<Record<string, number>>;
  readonly lastSteal?: StealEvent | null;
  readonly lastGift?: GiftEvent | null;
  readonly lastCaptainAbility?: CaptainAbilityEvent | null;
  readonly lastDiscovery?: DiscoveryEvent | null;
  /** Exposed only to El Vigía during targeted robbery, masked otherwise. */
  readonly robberInspectableResources?: Readonly<Record<string, readonly ResourceType[]>>;
  /** Set only during SPECIAL_BUILD. */
  readonly specialBuild?: SpecialBuild | null;
  readonly activeTradeOffer: TradeOffer | null;
  readonly nextTradeId: number;
  readonly maneuverDeck: readonly ManeuverCardType[];
  readonly maneuverPlayedThisTurn: boolean;
  readonly freeRoadsRemaining: number;
  readonly returnPhaseAfterRobber: 'ROLL_DICE' | 'MAIN_ACTION';
  readonly longestRoadOwnerId: string | null;
  readonly longestRoadLength: number;
  readonly largestArmyOwnerId: string | null;
  readonly largestArmySize: number;
  /** In «Alianzas», whoever was on turn when the team got there. */
  readonly winnerId: string | null;
  readonly winnerTeamId?: TeamId | null;
  /** In «Alianzas», the points that a team needs between all its members. */
  readonly victoryTarget: number;
  readonly logs: readonly TurnLogEntry[];
  readonly nextLogId: number;
}
