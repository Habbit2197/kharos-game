import { useState } from 'react';
import {
  getPlayerPieceCounts,
  getTeamStandings,
  getTotalResourceCards,
  getVictoryPointBreakdown,
  LARGEST_ARMY_MIN_KNIGHTS,
  LONGEST_ROAD_MIN_LENGTH,
  MAX_CITIES_PER_PLAYER,
  MAX_ROADS_PER_PLAYER,
  MAX_SETTLEMENTS_PER_PLAYER,
} from '../../core/gameEngine.ts';
import { ENCLAVE_TYPES } from '../../core/obsidianRules.ts';
import type { GameState, PlayerState } from '../../core/types.ts';
import { GameIcon } from './GameIcons.tsx';
import { ENCLAVES, TEAMS, getCaptainDef } from '../../i18n/game.ts';
import { showName, useT } from '../../i18n/index.ts';

/**
 * Compact strip with every navigator: public VP, hand size, route length and
 * knights, plus who holds Gran Ruta Comercial / Mayor Ejército. Tapping a chip
 * opens a transparent VP breakdown. «Alianzas» groups them under the points of each team.
 */
export function ScoreBoard({
  state,
  viewerId,
  routeLengths,
  awayIds,
}: {
  readonly state: GameState;
  readonly viewerId: string;
  readonly routeLengths: Readonly<Record<string, number>>;
  /** Online: people whose seat is kept while they are disconnected. */
  readonly awayIds?: ReadonlySet<string>;
}) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  const activeId = state.players[state.activePlayerIndex]?.id;
  const openPlayer = state.players.find((p) => p.id === openId) ?? null;

  const teams = getTeamStandings(state);
  const fleetClass = state.players.length > 4 ? 'is-fleet' : '';

  const renderChip = (player: PlayerState) => {
    const isActive = player.id === activeId;
    const cards = player.publicResourceCount ?? getTotalResourceCards(player.resources);
    const hasRoute = state.longestRoadOwnerId === player.id;
    const hasArmy = state.largestArmyOwnerId === player.id;
    const discardOwed = state.pendingDiscards?.[player.id];
    const isAway = awayIds?.has(player.id) === true;
    return (
      <button
        key={player.id}
        type="button"
        role="listitem"
        data-player-chip={player.id}
        className={`score-chip ${isActive ? 'is-active' : ''} ${
          player.id === viewerId ? 'is-viewer' : ''
        } ${openId === player.id ? 'is-open' : ''} ${isAway ? 'is-away' : ''}`}
        style={{ '--chip-color': player.color } as React.CSSProperties}
        onClick={() => setOpenId((prev) => (prev === player.id ? null : player.id))}
        aria-label={`${t.score.chip(showName(player.name), player.victoryPoints)}${isAway ? ` · ${t.game.awayBadge}` : ''}`}
      >
        <span className="score-token" aria-hidden="true" />
        <span className="score-name">{player.name.replace(' (IA)', '')}</span>
        <span className="score-vp">{player.victoryPoints}</span>
        <span className="score-stats">
          <span title={t.score.cards}>
            <GameIcon name="card" size={11} />
            {cards}
          </span>
          <span
            className={hasRoute ? 'is-title' : ''}
            title={t.score.route(LONGEST_ROAD_MIN_LENGTH)}
          >
            <GameIcon name="road" size={11} />
            {routeLengths[player.id] ?? 0}
          </span>
          <span
            className={hasArmy ? 'is-title' : ''}
            title={t.score.lookouts(LARGEST_ARMY_MIN_KNIGHTS)}
          >
            <GameIcon name="shield" size={11} />
            {player.knightsPlayed}
          </span>
        </span>
        {isAway && (
          <span className="score-away" title={t.game.awayBadge}>
            <GameIcon name="wind" size={10} />
            {t.game.awayBadge}
          </span>
        )}
        {discardOwed !== undefined && (
          <span className="score-alert" title={t.score.mustDiscard}>
            −{discardOwed}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="scoreboard-wrap">
      {teams.length > 0 ? (
        <div className={`scoreboard is-alliance ${fleetClass}`} role="group" aria-label={t.score.teams}>
          {teams.map(({ teamId, points, players }) => (
            <section
              key={teamId}
              className="team-block"
              data-team={teamId}
              style={{ '--team-color': TEAMS[teamId].color } as React.CSSProperties}
              aria-label={t.score.teamPoints(TEAMS[teamId].name, points, state.victoryTarget)}
            >
              <div className="team-head">
                <span className="team-name">{TEAMS[teamId].name}</span>
                <span className="team-points">
                  <strong>{points}</strong>/{state.victoryTarget} {t.score.vp}
                </span>
              </div>
              <div className="team-chips" role="list">
                {players.map(renderChip)}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className={`scoreboard ${fleetClass}`} role="list" aria-label={t.score.navigators}>
          {state.players.map(renderChip)}
        </div>
      )}

      {openPlayer && (
        <VpBreakdownPopover
          state={state}
          player={openPlayer}
          isViewer={openPlayer.id === viewerId}
          routeLength={routeLengths[openPlayer.id] ?? 0}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

function VpBreakdownPopover({
  state,
  player,
  isViewer,
  routeLength,
  onClose,
}: {
  readonly state: GameState;
  readonly player: PlayerState;
  readonly isViewer: boolean;
  readonly routeLength: number;
  readonly onClose: () => void;
}) {
  const t = useT();
  const breakdown = getVictoryPointBreakdown(state, player.id);
  const pieces = getPlayerPieceCounts(state, player.id);
  const captain = getCaptainDef(player.captainId);
  const enclaves = ENCLAVE_TYPES.flatMap((id) => {
    const count = Object.values(state.buildings).filter(
      (b) => b.ownerId === player.id && b.enclave === id,
    ).length;
    return count > 0 ? [`${ENCLAVES[id].shortName}${count > 1 ? ` ×${count}` : ''}`] : [];
  });
  const hiddenUnknown = !isViewer && (player.publicManeuverCount ?? 0) > 0;

  const rows: readonly { readonly label: string; readonly value: number; readonly detail: string }[] = [
    { label: t.score.ports, value: breakdown.settlements, detail: t.score.portsDetail(pieces.settlements) },
    { label: t.score.citadels, value: breakdown.cities, detail: enclaves.length > 0 ? enclaves.join(', ') : t.score.citadelsDetail(pieces.cities) },
    {
      label: t.score.tradeRoute,
      value: breakdown.longestRoad,
      detail: state.longestRoadOwnerId === player.id ? t.score.stretches(state.longestRoadLength) : t.score.ownStretches(routeLength),
    },
    {
      label: t.score.army,
      value: breakdown.largestArmy,
      detail: t.score.lookoutCount(player.knightsPlayed),
    },
  ];

  return (
    <div className="vp-popover" role="dialog" aria-label={t.score.breakdown(showName(player.name))} onClick={onClose}>
      <div className="vp-popover-head">
        <span className="score-token" style={{ '--chip-color': player.color } as React.CSSProperties} />
        <div>
          <strong>{showName(player.name)}</strong>
          <small style={{ color: captain.accentColor }}>{captain.name}</small>
        </div>
        <span className="vp-popover-total">
          {isViewer ? breakdown.total : player.victoryPoints}
          <small>{player.teamId ? t.score.vpSuffix : `/${state.victoryTarget}`}</small>
        </span>
      </div>
      <ul className="vp-popover-rows">
        {rows.map((row) => (
          <li key={row.label} className={row.value > 0 ? 'has-points' : ''}>
            <span>{row.label}</span>
            <small>{row.detail}</small>
            <strong>{row.value > 0 ? `+${row.value}` : '—'}</strong>
          </li>
        ))}
        <li className={breakdown.hiddenCards > 0 ? 'has-points' : ''}>
          <span>{t.score.expedition}</span>
          <small>{isViewer ? t.score.hidden : hiddenUnknown ? t.score.maybeHidden : t.score.noneShown}</small>
          <strong>{isViewer && breakdown.hiddenCards > 0 ? `+${breakdown.hiddenCards}` : hiddenUnknown ? '?' : '—'}</strong>
        </li>
      </ul>
      <div className="vp-popover-pieces">
        <span>
          <GameIcon name="road" size={12} /> {pieces.roadsLeft}/{MAX_ROADS_PER_PLAYER}
        </span>
        <span>
          <GameIcon name="port" size={12} /> {pieces.settlementsLeft}/{MAX_SETTLEMENTS_PER_PLAYER}
        </span>
        <span>
          <GameIcon name="citadel" size={12} /> {pieces.citiesLeft}/{MAX_CITIES_PER_PLAYER}
        </span>
        <small>{t.score.reserve}</small>
      </div>
    </div>
  );
}
