import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { BOT_LEVELS } from '../../core/botPlayer.ts';
import type { CampaignChapterId } from '../../core/campaign.ts';
import { CAPTAIN_ORDER, STARTER_CAPTAINS } from '../../core/captains.ts';
import type { CaptainId } from '../../core/captains.ts';
import { SEAT_PRESETS } from '../../core/gameEngine.ts';
import {
  GRAND_FLEET_MIN_PLAYERS,
  NEW_MATCH_OPTIONS,
  SEAT_COUNTS,
} from '../../core/gameOptions.ts';
import type { GameOptions, SeatCount } from '../../core/gameOptions.ts';
import {
  areTeamsEven,
  getOtherTeam,
  getSmallerTeam,
  isAllianceCrew,
  TEAM_IDS,
} from '../../core/teams.ts';
import type { BotLevel, PlayerConfig, TeamId } from '../../core/types.ts';
import type { useMultiplayerGame } from '../../hooks/useMultiplayerGame.ts';
import { readNavigatorProfile } from '../../utils/navigatorProfile.ts';
import { applyUpdate, useHasNetwork, useUpdateReady } from '../../utils/pwa.ts';
import { playUiTap } from '../../utils/soundEffects.ts';
import { CaptainEmblem } from '../CaptainEmblem.tsx';
import { LanguageToggle } from '../LanguageToggle.tsx';
import { GameIcon } from '../hud/GameIcons.tsx';
import type { GameIconName } from '../hud/GameIcons.tsx';
import { GameOptionsPicker } from '../hud/GameOptionsPicker.tsx';
import { SoundToggle } from '../hud/SoundToggle.tsx';
import { CampaignModal, HowToPlayModal, LazyPanel, MedalsModal } from '../lazyPanels.tsx';
import { CaptainPicker } from './CaptainPicker.tsx';
import { ConnectionStatus } from './ConnectionStatus.tsx';
import { InviteButton } from './InviteButton.tsx';
import { KharosMark } from './KharosMark.tsx';
import { MenuBackdrop } from './MenuBackdrop.tsx';
import { PlayerStatsStrip } from './PlayerStatsStrip.tsx';
import './menu.css';
import { TEAMS, getCaptainDef } from '../../i18n/game.ts';
import { getT, showName, useT } from '../../i18n/index.ts';
import { localizeMessage } from '../../i18n/messages.ts';

type Multiplayer = ReturnType<typeof useMultiplayerGame>;
type LocalMode = 'vs_bots' | 'pass_and_play';
type View = 'menu' | LocalMode | 'online';

const MENU_ENTRIES: readonly {
  readonly view: Exclude<View, 'menu'>;
  readonly icon: GameIconName;
  readonly title: string;
  readonly hint: string;
}[] = [
  { view: 'vs_bots', icon: 'helm', get title() { return getT().menu.vsBots; }, get hint() { return getT().menu.vsBotsHint; } },
  { view: 'pass_and_play', icon: 'hand', get title() { return getT().menu.passPlay; }, get hint() { return getT().menu.passPlayHint; } },
  { view: 'online', icon: 'compass', title: 'Online', get hint() { return getT().menu.onlineHint; } },
];

const BOT_LEVEL_LABELS: Readonly<Record<BotLevel, { readonly title: string; readonly hint: string }>> = {
  apprentice: { get title() { return getT().menu.apprentice; }, get hint() { return getT().menu.apprenticeHint; } },
  navigator: { get title() { return getT().menu.navigator; }, get hint() { return getT().menu.navigatorHint; } },
  strategist: { get title() { return getT().menu.strategist; }, get hint() { return getT().menu.strategistHint; } },
};

/** Request failures already reach the player through `mp.error`. */
function ignoreRejection(promise: Promise<unknown>): void {
  promise.catch(() => {});
}

function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly title: string; readonly hint?: string }[];
  readonly value: T;
  readonly onChange: (next: T) => void;
}) {
  return (
    <div className="game-options" role="group" aria-label={label}>
      <span className="trade-label">{label}</span>
      <div className="option-row">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`option-btn ${option.value === value ? 'is-active' : ''}`}
            aria-pressed={option.value === value}
            onClick={() => {
              playUiTap();
              onChange(option.value);
            }}
          >
            <strong>{option.title}</strong>
            {option.hint && <small>{option.hint}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Same teams that the server deals in an online room. */
const ALTERNATE_TEAMS = SEAT_PRESETS.reduce<readonly TeamId[]>(
  (teams) => [...teams, getSmallerTeam(teams.map((teamId) => ({ teamId })))],
  [],
);

const SEAT_OPTIONS = SEAT_COUNTS.map((count) => ({
  value: count,
  title: `${count}`,
  hint: count >= GRAND_FLEET_MIN_PLAYERS ? getT().menu.grandFleet : getT().menu.seatsHint,
}));

/** The crew in one list or, with a `teamSize`, under the name of each team. */
function CrewList<T extends { readonly teamId?: TeamId }>({
  members,
  teamSize,
  isSingle = false,
  renderSeat,
}: {
  readonly members: readonly T[];
  /** null outside «Alianzas». */
  readonly teamSize: number | null;
  readonly isSingle?: boolean;
  readonly renderSeat: (member: T) => ReactNode;
}) {
  const t = useT();
  if (teamSize === null) {
    return (
      <ul className={`crew-list ${isSingle ? 'is-single' : ''}`} aria-label={t.menu.navigators}>
        {members.map(renderSeat)}
      </ul>
    );
  }
  return (
    <div className="crew-teams">
      {TEAM_IDS.map((teamId) => {
        const team = members.filter((member) => member.teamId === teamId);
        return (
          <section
            key={teamId}
            className="crew-team"
            data-team={teamId}
            style={{ '--team-color': TEAMS[teamId].color } as CSSProperties}
          >
            <h3>
              {TEAMS[teamId].name}
              <small>
                {t.menu.ofTeam(team.length, teamSize)}
              </small>
            </h3>
            <ul className="crew-list is-single" aria-label={TEAMS[teamId].name}>
              {team.map(renderSeat)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function SwapTeamButton({
  name,
  teamId,
  disabled = false,
  onSwap,
}: {
  readonly name: string;
  readonly teamId: TeamId;
  readonly disabled?: boolean;
  readonly onSwap: (teamId: TeamId) => void;
}) {
  const t = useT();
  const target = getOtherTeam(teamId);
  const label = t.menu.moveTeam(name, TEAMS[target].name);
  return (
    <button
      type="button"
      className="crew-captain crew-swap"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => {
        playUiTap();
        onSwap(target);
      }}
    >
      <GameIcon name="trade" size={17} />
    </button>
  );
}

function Panel({
  title,
  onBack,
  backLabel,
  sound,
  footer,
  children,
}: {
  readonly title: string;
  readonly onBack: () => void;
  readonly backLabel: string;
  readonly sound: ReactNode;
  readonly footer: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="brass-panel setup-panel" aria-label={title}>
      <header className="panel-head">
        <button type="button" className="icon-btn" onClick={onBack} aria-label={backLabel}>
          <GameIcon name="back" size={20} />
        </button>
        <h1>{title}</h1>
        {sound}
      </header>
      <div className="panel-body">{children}</div>
      <footer className="panel-foot">{footer}</footer>
    </section>
  );
}

function LocalSetup({
  mode,
  sound,
  onBack,
  onStart,
}: {
  readonly mode: LocalMode;
  readonly sound: ReactNode;
  readonly onBack: () => void;
  readonly onStart: (players: readonly PlayerConfig[], options: GameOptions) => void;
}) {
  const t = useT();
  const vsBots = mode === 'vs_bots';
  const [seats, setSeats] = useState<SeatCount>(4);
  const [botLevel, setBotLevel] = useState<BotLevel>('navigator');
  const [options, setOptions] = useState<GameOptions>(NEW_MATCH_OPTIONS);
  const [crew, setCrew] = useState(() =>
    SEAT_PRESETS.map((preset, idx) => ({
      ...preset,
      // The first seat against the AI is whoever owns this device
      name: (vsBots && idx === 0 && readNavigatorProfile().name) || preset.name,
      // People start from captains that nobody has to unlock
      captainId: vsBots
        ? CAPTAIN_ORDER[idx % CAPTAIN_ORDER.length]
        : STARTER_CAPTAINS[idx % STARTER_CAPTAINS.length],
    })),
  );
  const [selectedSeat, setSelectedSeat] = useState(0);
  /** Team of each seat in «Alianzas», always even: changing one seat swaps it with another. */
  const [teams, setTeams] = useState<readonly TeamId[]>(ALTERNATE_TEAMS);
  const isAlliance = options.alliances === true && isAllianceCrew(seats);
  const activeSeat = Math.min(selectedSeat, seats - 1);
  const selected = crew[activeSeat];

  const updateSeat = (index: number, patch: { name?: string; captainId?: CaptainId }) => {
    setCrew((prev) => prev.map((seat, idx) => (idx === index ? { ...seat, ...patch } : seat)));
  };

  const changeSeats = (next: SeatCount) => {
    setSeats(next);
    setTeams(ALTERNATE_TEAMS);
  };

  /** Trades places with whoever holds the same position in the other team. */
  const swapTeam = (index: number) => {
    const seatsOf = (teamId: TeamId) =>
      teams.slice(0, seats).flatMap((id, idx) => (id === teamId ? [idx] : []));
    const own = teams[index];
    const other = getOtherTeam(own);
    const partner = seatsOf(other)[seatsOf(own).indexOf(index)];
    setTeams(teams.map((id, idx) => (idx === index ? other : idx === partner ? own : id)));
  };

  const start = () => {
    onStart(
      crew.slice(0, seats).map((base, idx): PlayerConfig => {
        const seat = isAlliance ? { ...base, teamId: teams[idx] } : base;
        const name = seat.name.trim();
        return vsBots && idx > 0
          ? { ...seat, name: `${name || `Bot ${idx}`} (IA)`, isBot: true, botLevel }
          : { ...seat, name: name || t.menu.numbered(idx + 1), isBot: false };
      }),
      options,
    );
  };

  return (
    <Panel
      title={vsBots ? t.menu.vsBots : t.menu.passPlay}
      onBack={onBack}
      backLabel={t.menu.backToMenu}
      sound={sound}
      footer={
        <button type="button" className="primary-cta-btn cta-roll" onClick={start}>
          {t.menu.setSail}
        </button>
      }
    >
      <Choice label={t.menu.crew} options={SEAT_OPTIONS} value={seats} onChange={changeSeats} />
      {vsBots && (
        <Choice
          label={t.menu.aiLevel}
          options={BOT_LEVELS.map((level) => ({ value: level, ...BOT_LEVEL_LABELS[level] }))}
          value={botLevel}
          onChange={setBotLevel}
        />
      )}
      <GameOptionsPicker
        value={options}
        onChange={setOptions}
        crewSize={seats}
      />

      <CrewList
        members={crew.slice(0, seats).map((seat, idx) => ({ seat, idx, teamId: teams[idx] }))}
        teamSize={isAlliance ? seats / 2 : null}
        renderSeat={({ seat, idx, teamId }) => (
          <li key={seat.id} className={`crew-seat ${idx === activeSeat ? 'is-active' : ''}`}>
            <span className="start-player-dot" style={{ backgroundColor: seat.color }} aria-hidden="true" />
            <input
              type="text"
              maxLength={16}
              value={seat.name}
              onFocus={() => setSelectedSeat(idx)}
              onChange={(e) => updateSeat(idx, { name: e.target.value })}
              placeholder={t.menu.numbered(idx + 1)}
              aria-label={vsBots && idx > 0 ? t.menu.aiName(idx) : t.menu.humanName(idx + 1)}
            />
            {isAlliance && (
              <SwapTeamButton
                name={seat.name.trim() || t.menu.numbered(idx + 1)}
                teamId={teamId}
                onSwap={() => swapTeam(idx)}
              />
            )}
            <button
              type="button"
              className="crew-captain"
              aria-pressed={idx === activeSeat}
              aria-label={t.menu.chooseCaptain(seat.name || t.menu.numbered(idx + 1), getCaptainDef(seat.captainId).name)}
              onClick={() => {
                playUiTap();
                setSelectedSeat(idx);
              }}
            >
              <CaptainEmblem captainId={seat.captainId} size={22} />
            </button>
          </li>
        )}
      />

      <CaptainPicker
        label={t.menu.captainOf(selected.name.trim() || t.menu.numberedActive(activeSeat + 1))}
        value={selected.captainId}
        onChange={(captainId) => updateSeat(activeSeat, { captainId })}
      />
    </Panel>
  );
}

function OnlineSetup({
  mp,
  sound,
  inviteCode,
  onBack,
}: {
  readonly mp: Multiplayer;
  readonly sound: ReactNode;
  readonly inviteCode: string | null;
  readonly onBack: () => void;
}) {
  const t = useT();
  const hasNetwork = useHasNetwork();
  const [tab, setTab] = useState<'create' | 'join'>(inviteCode ? 'join' : 'create');
  const [seats, setSeats] = useState<SeatCount>(4);
  const [options, setOptions] = useState<GameOptions>(NEW_MATCH_OPTIONS);
  const [name, setName] = useState(
    () => readNavigatorProfile().name || (inviteCode ? '' : SEAT_PRESETS[0].name),
  );
  const [captainId, setCaptainId] = useState<CaptainId>(CAPTAIN_ORDER[0]);
  const [code, setCode] = useState(inviteCode ?? '');
  /** A Create or Join on its way, maybe waiting for the server to wake up. */
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isConfigured = mp.serverUrl !== null;
  const canSubmit =
    isConfigured && !isSubmitting && (tab === 'create' || code.trim().length === 4);

  // Connecting on arrival wakes the server while the player fills in the form
  const { connect, warmUpServer } = mp;
  useEffect(() => {
    void warmUpServer();
    ignoreRejection(connect());
  }, [connect, warmUpServer]);

  // Pressing while the server wakes up is fine: the request waits for the connection
  const submit = () => {
    if (!canSubmit) return;
    playUiTap();
    setIsSubmitting(true);
    const done = () => setIsSubmitting(false);
    if (tab === 'create') {
      mp.createRoom(name, seats, captainId, options).then(done, done);
    } else {
      // joinRoom has no captain field: the choice is sent once seated
      mp.joinRoom(code, name)
        // Back to a seat already taken (or a match under way): the captain is already chosen
        .then((data) => (data.reconnected || data.room.started ? undefined : mp.selectCaptain(captainId)))
        .then(done, done);
    }
  };
  const isWaitingServer = mp.status !== 'connected';

  return (
    <Panel
      title="Online"
      onBack={onBack}
      backLabel={t.menu.backToMenu}
      sound={sound}
      footer={
        <>
          {mp.error && (
            <div className="error-banner" role="alert">
              {localizeMessage(mp.error)}
            </div>
          )}
          {isSubmitting && isWaitingServer && <p className="setup-note">{t.menu.queuedNote}</p>}
          <button
            type="button"
            className={`primary-cta-btn ${canSubmit ? 'cta-roll' : 'cta-waiting'}`}
            disabled={!canSubmit}
            onClick={submit}
          >
            {isSubmitting
              ? t.menu.connecting
              : tab === 'create'
                ? isWaitingServer && isConfigured ? t.menu.createWhenAwake : t.menu.createRoom
                : isWaitingServer && isConfigured ? t.menu.joinWhenAwake : t.menu.joinRoom}
          </button>
        </>
      }
    >
      <ConnectionStatus mp={mp} canCancel />
      {!hasNetwork && (
        <p className="setup-note">
          {t.menu.noNetwork}
        </p>
      )}
      {inviteCode && (
        <p className="setup-note">
          {t.menu.invited(inviteCode)}
        </p>
      )}

      <Choice
        label={t.menu.room}
        options={[
          { value: 'create', title: t.menu.create, hint: t.menu.createHint },
          { value: 'join', title: t.menu.join, hint: t.menu.joinHint },
        ]}
        value={tab}
        onChange={setTab}
      />

      <label className="menu-field">
        <span className="trade-label">{t.menu.yourName}</span>
        <input type="text" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.menu.navigator} />
      </label>

      {tab === 'create' ? (
        <>
          <Choice label={t.menu.crew} options={SEAT_OPTIONS} value={seats} onChange={setSeats} />
          <GameOptionsPicker
            withTurnLimit
            crewSize={seats}
            value={options}
            onChange={setOptions}
          />
          <p className="setup-note">
            {t.menu.fillSeats}
          </p>
        </>
      ) : (
        <label className="menu-field">
          <span className="trade-label">{t.menu.roomCode}</span>
          <input
            type="text"
            className="menu-code"
            maxLength={4}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCD"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      )}

      <CaptainPicker label={t.menu.yourCaptain} value={captainId} onChange={setCaptainId} />
    </Panel>
  );
}

function OnlineLobby({
  mp,
  sound,
  room,
}: {
  readonly mp: Multiplayer;
  readonly sound: ReactNode;
  readonly room: NonNullable<Multiplayer['room']>;
}) {
  const t = useT();
  const isHost = room.hostPlayerId === mp.playerId;
  const me = room.players.find((p) => p.id === mp.playerId);
  const isReady = me?.ready === true;
  const offline = room.players.filter((p) => !p.isHost && !p.isBot && !p.connected);
  const unreadyCount = room.players.filter((p) => !p.isHost && !p.ready && p.connected).length;
  const hasCrew = room.players.length >= 2;
  const freeSeats = room.maxPlayers - room.players.length;
  const hasFreeSeat = freeSeats > 0;
  const isAlliance = room.options?.alliances === true;
  const teamProblem = !isAlliance
    ? null
    : hasFreeSeat
      ? t.menu.missing(room.players.length, room.maxPlayers)
      : areTeamsEven(room.players)
        ? null
        : t.menu.evenTeams;
  /** Everything that keeps the host from starting, the most urgent first. */
  const blockers = [
    !mp.connected && t.menu.startOffline,
    !hasCrew && t.menu.needOne,
    offline.length > 0 && t.menu.waitingReconnect(offline.map((p) => showName(p.name)).join(', ')),
    unreadyCount > 0 &&
      t.menu.waitingFor(unreadyCount === 1 ? t.menu.oneUnready : t.menu.unready(unreadyCount)),
    teamProblem,
  ].filter((reason): reason is string => typeof reason === 'string');
  const canStart = blockers.length === 0;
  const [botLevel, setBotLevel] = useState<BotLevel>('navigator');
  const emptySeats = Array.from({ length: isAlliance ? 0 : freeSeats }, (_, idx) => idx);

  return (
    <Panel
      title={t.menu.roomTitle(room.code)}
      onBack={mp.leaveRoom}
      backLabel={t.menu.leaveRoom}
      sound={sound}
      footer={
        <>
          {mp.error && (
            <div className="error-banner" role="alert">
              {localizeMessage(mp.error)}
            </div>
          )}
          {isHost && blockers.length > 1 && (
            <div className="start-reasons" role="status">
              <small>{t.menu.startBlocked}</small>
              <ul>
                {blockers.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
          {isHost && canStart && hasFreeSeat && !isAlliance && (
            <p className="setup-note">
              {freeSeats === 1 ? t.menu.oneFreeSeat : t.menu.freeSeats(freeSeats)}
            </p>
          )}
          {isHost ? (
            <button
              type="button"
              className={`primary-cta-btn ${canStart ? 'cta-roll' : 'cta-waiting'}`}
              disabled={!canStart}
              onClick={() => ignoreRejection(mp.startGame())}
            >
              {canStart ? t.menu.startMatch : blockers[0]}
            </button>
          ) : (
            <button
              type="button"
              className={`primary-cta-btn ${isReady ? 'cta-waiting' : 'cta-roll'}`}
              aria-pressed={isReady}
              disabled={!mp.connected}
              onClick={() => {
                playUiTap();
                ignoreRejection(mp.setReady(!isReady));
              }}
            >
              {isReady ? t.menu.cancel : t.menu.iAmReady}
            </button>
          )}
        </>
      }
    >
      <ConnectionStatus mp={mp} />
      {hasFreeSeat && <InviteButton code={room.code} />}
      <p className="setup-note">
        {t.menu.aboard(room.players.length, room.maxPlayers)}
        {!isHost && isReady && t.menu.readyNote}
      </p>

      <CrewList
        isSingle
        members={room.players}
        teamSize={isAlliance ? room.maxPlayers / 2 : null}
        renderSeat={(p) => (
          <li
            key={p.id}
            className={`crew-seat ${p.id === mp.playerId ? 'is-active' : ''} ${p.connected || p.isBot ? '' : 'is-offline'}`}
          >
            <span
              className={`start-player-dot ${p.isBot ? '' : p.connected ? 'is-online' : 'is-away'}`}
              style={{ backgroundColor: p.color }}
              aria-hidden="true"
            />
            <span className="crew-name">
              <strong>{showName(p.name)}</strong>
              <small>
                {[
                  getCaptainDef(p.captainId).name,
                  p.isBot && p.botLevel && BOT_LEVEL_LABELS[p.botLevel].title,
                  p.isHost && t.menu.host,
                  p.id === mp.playerId && t.menu.you,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            {!p.isBot && !p.connected ? (
              <span className="ready-tag is-away">
                <GameIcon name="close" size={13} />
                {t.menu.offline}
              </span>
            ) : (
              !p.isHost && (
                <span className={`ready-tag ${p.ready ? 'is-ready' : ''}`}>
                  <GameIcon name={p.ready ? 'check' : 'hourglass'} size={13} />
                  {p.ready ? t.menu.ready : t.menu.pending}
                </span>
              )
            )}
            <CaptainEmblem captainId={p.captainId} size={22} />
            {isAlliance && p.teamId && (isHost || p.id === mp.playerId) && (
              <SwapTeamButton
                name={showName(p.name)}
                teamId={p.teamId}
                disabled={!mp.connected}
                onSwap={(teamId) => ignoreRejection(mp.selectTeam(teamId, p.id))}
              />
            )}
            {isHost && !p.isHost && (p.isBot || !p.connected) && (
              <button
                type="button"
                className="crew-captain"
                aria-label={t.menu.removeSeat(showName(p.name))}
                disabled={!mp.connected}
                onClick={() => {
                  playUiTap();
                  ignoreRejection(mp.removeSeat(p.id));
                }}
              >
                <GameIcon name="close" size={16} />
              </button>
            )}
          </li>
        )}
      />
      {emptySeats.length > 0 && (
        <ul className="crew-list is-single crew-free" aria-label={t.menu.freeSeat}>
          {emptySeats.map((idx) => (
            <li key={idx} className="crew-seat is-free">
              <span className="start-player-dot" aria-hidden="true" />
              <span className="crew-name">
                <strong>{t.menu.freeSeat}</strong>
                <small>{isHost ? t.menu.freeSeatHostHint : t.menu.freeSeatGuestHint}</small>
              </span>
            </li>
          ))}
        </ul>
      )}

      {isHost && hasFreeSeat && (
        <div className="add-bot">
          <Choice
            label={t.menu.fillSeat}
            options={BOT_LEVELS.map((level) => ({ value: level, ...BOT_LEVEL_LABELS[level] }))}
            value={botLevel}
            onChange={setBotLevel}
          />
          <button
            type="button"
            className="add-bot-btn"
            disabled={!mp.connected}
            onClick={() => {
              playUiTap();
              ignoreRejection(mp.addBot(botLevel));
            }}
          >
            <GameIcon name="helm" size={16} />
            {t.menu.add(BOT_LEVEL_LABELS[botLevel].title)}
          </button>
        </div>
      )}

      {room.options && (
        <GameOptionsPicker
          withTurnLimit
          crewSize={room.maxPlayers}
          value={room.options}
          onChange={isHost ? (next) => ignoreRejection(mp.updateRoomOptions(next)) : undefined}
        />
      )}

      {me && (
        <CaptainPicker
          label={t.menu.yourCaptain}
          value={me.captainId}
          onChange={(captainId) => ignoreRejection(mp.selectCaptain(captainId))}
        />
      )}
    </Panel>
  );
}

/** Shown after a page reload while the seat in an active room is claimed back. */
function ResumePanel({
  mp,
  sound,
  onCancel,
}: {
  readonly mp: Multiplayer;
  readonly sound: ReactNode;
  readonly onCancel: () => void;
}) {
  const t = useT();
  return (
    <Panel
      title={t.menu.resumeTitle(mp.savedSession?.roomCode ?? '')}
      onBack={onCancel}
      backLabel={t.menu.cancelToMenu}
      sound={sound}
      footer={
        <button type="button" className="primary-cta-btn cta-waiting" onClick={onCancel}>
          {t.menu.goToMenu}
        </button>
      }
    >
      <p className="setup-note">
        {t.menu.resuming}{mp.savedSession ? t.menu.resumingAs(mp.savedSession.playerName) : ''}…
      </p>
      <ConnectionStatus mp={mp} canCancel />
    </Panel>
  );
}

/** A started match: the player picks their own seat among the disconnected ones. */
function SeatChoicePanel({
  mp,
  sound,
  choice,
}: {
  readonly mp: Multiplayer;
  readonly sound: ReactNode;
  readonly choice: NonNullable<Multiplayer['seatChoice']>;
}) {
  const t = useT();
  const [claiming, setClaiming] = useState<string | null>(null);
  return (
    <Panel
      title={t.menu.seatChoiceTitle(choice.code)}
      onBack={() => {
        playUiTap();
        mp.clearSeatChoice();
        mp.clearError();
      }}
      backLabel={t.menu.backToMenu}
      sound={sound}
      footer={
        mp.error ? (
          <div className="error-banner" role="alert">
            {localizeMessage(mp.error)}
          </div>
        ) : undefined
      }
    >
      <p className="setup-note">{t.menu.seatChoiceHint}</p>
      <div className="seat-claim-list" role="list">
        {choice.seats.map((seat) => (
          <button
            key={seat.id}
            type="button"
            role="listitem"
            className="menu-entry seat-claim"
            disabled={claiming !== null}
            style={{ '--seat-color': seat.color } as CSSProperties}
            onClick={() => {
              playUiTap();
              setClaiming(seat.id);
              mp.joinRoom(choice.code, choice.playerName || seat.name, seat.id).then(
                () => setClaiming(null),
                () => setClaiming(null),
              );
            }}
          >
            <CaptainEmblem captainId={seat.captainId} size={34} />
            <span>
              <strong>{claiming === seat.id ? t.menu.connecting : t.menu.claimSeat(showName(seat.name))}</strong>
              <small>{t.menu.seatAway}</small>
            </span>
            <span className="seat-claim-swatch" aria-hidden="true" />
          </button>
        ))}
      </div>
    </Panel>
  );
}

export function StartScreen({
  mp,
  isMuted,
  onToggleMute,
  onStartLocal,
  onStartGuided,
  onStartCampaign,
  campaignCaptainId,
  inviteCode,
  onInviteDismissed,
}: {
  readonly mp: Multiplayer;
  readonly isMuted: boolean;
  readonly onToggleMute: () => void;
  readonly onStartLocal: (players: readonly PlayerConfig[], options: GameOptions) => void;
  readonly onStartGuided: () => void;
  readonly onStartCampaign: (chapterId: CampaignChapterId, captainId: CaptainId) => void;
  /** Captain of the chapter just left, to come back to the campaign. null from anywhere else. */
  readonly campaignCaptainId: CaptainId | null;
  /** Room of the invitation link that opened the app. */
  readonly inviteCode: string | null;
  readonly onInviteDismissed: () => void;
}) {
  const t = useT();
  const hasNetwork = useHasNetwork();
  const isUpdateReady = useUpdateReady();
  const [view, setView] = useState<View>(inviteCode ? 'online' : 'menu');
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isTrophiesOpen, setIsTrophiesOpen] = useState(false);
  const [isCampaignOpen, setIsCampaignOpen] = useState(campaignCaptainId !== null);

  const go = (next: View) => {
    playUiTap();
    mp.clearError();
    setView(next);
  };

  const leaveOnline = () => {
    mp.disconnect();
    onInviteDismissed();
    go('menu');
  };

  const sound = <SoundToggle isMuted={isMuted} onToggle={onToggleMute} />;

  let content: ReactNode;
  if (mp.room && !mp.room.started) {
    content = <OnlineLobby mp={mp} sound={sound} room={mp.room} />;
  } else if (mp.seatChoice) {
    content = <SeatChoicePanel mp={mp} sound={sound} choice={mp.seatChoice} />;
  } else if (mp.isResuming) {
    content = <ResumePanel mp={mp} sound={sound} onCancel={leaveOnline} />;
  } else if (view === 'online') {
    content = <OnlineSetup mp={mp} sound={sound} inviteCode={inviteCode} onBack={leaveOnline} />;
  } else if (view !== 'menu') {
    content = (
      <LocalSetup
        key={view}
        mode={view}
        sound={sound}
        onBack={() => go('menu')}
        onStart={onStartLocal}
      />
    );
  } else {
    content = (
      <div className="main-menu">
        <div className="menu-language">
          <LanguageToggle />
        </div>
        <div className="menu-sound">{sound}</div>
        <h1 className="menu-title">
          <KharosMark size={84} className="menu-mark" />
          <span>Kharos</span>
          <span className="sr-only">: </span>
          <small>{t.menu.subtitle}</small>
        </h1>
        <nav className="brass-panel menu-panel" aria-label={t.menu.label}>
          {mp.savedSession && (
            <button
              type="button"
              className="menu-entry is-resume"
              disabled={mp.connecting}
              onClick={() => {
                playUiTap();
                ignoreRejection(mp.resumeSavedSession());
              }}
            >
              <GameIcon name="anchor" size={24} />
              <span>
                <strong>
                  {mp.savedSession.started
                    ? t.menu.backToMatch(mp.savedSession.roomCode)
                    : t.menu.backToRoom(mp.savedSession.roomCode)}
                </strong>
                <small>{t.menu.as(mp.savedSession.playerName)}</small>
              </span>
            </button>
          )}
          {isUpdateReady && (
            <button type="button" className="menu-entry is-resume" onClick={applyUpdate}>
              <GameIcon name="spark" size={24} />
              <span>
                <strong>{t.menu.update}</strong>
                <small>{t.menu.updateHint}</small>
              </span>
            </button>
          )}
          <button
            type="button"
            className="menu-entry"
            onClick={() => {
              playUiTap();
              setIsCampaignOpen(true);
            }}
          >
            <GameIcon name="volcano" size={24} />
            <span>
              <strong>{t.menu.campaign}</strong>
              <small>{t.menu.campaignHint}</small>
            </span>
          </button>
          {MENU_ENTRIES.map((entry) => (
            <button key={entry.view} type="button" className="menu-entry" onClick={() => go(entry.view)}>
              <GameIcon name={entry.icon} size={24} />
              <span>
                <strong>{entry.title}</strong>
                <small>{entry.view === 'online' && !hasNetwork ? t.menu.needsNetwork : entry.hint}</small>
              </span>
            </button>
          ))}
          <button
            type="button"
            className="menu-entry"
            onClick={() => {
              playUiTap();
              onStartGuided();
            }}
          >
            <GameIcon name="lantern" size={24} />
            <span>
              <strong>{t.menu.guided}</strong>
              <small>{t.menu.guidedHint}</small>
            </span>
          </button>
          <button
            type="button"
            className="menu-entry"
            onClick={() => {
              playUiTap();
              setIsGuideOpen(true);
            }}
          >
            <GameIcon name="book" size={24} />
            <span>
              <strong>{t.menu.howTo}</strong>
              <small>{t.menu.howToHint}</small>
            </span>
          </button>
          {mp.error && (
            <div className="error-banner" role="alert">
              {localizeMessage(mp.error)}
            </div>
          )}
          {mp.savedSession && mp.status === 'idle' && mp.connectionIssue && mp.connectionIssue.kind !== 'config' && (
            <ConnectionStatus mp={mp} onRetry={() => ignoreRejection(mp.resumeSavedSession())} />
          )}
          <PlayerStatsStrip key={`${isTrophiesOpen}`} onOpenTrophies={() => setIsTrophiesOpen(true)} />
        </nav>
      </div>
    );
  }

  return (
    <div className="menu-shell">
      <MenuBackdrop />
      {content}
      {isGuideOpen && (
        <LazyPanel>
          <HowToPlayModal onClose={() => setIsGuideOpen(false)} onStartGuided={onStartGuided} />
        </LazyPanel>
      )}
      {isCampaignOpen && (
        <LazyPanel>
          <CampaignModal
            initialCaptainId={campaignCaptainId}
            onStart={onStartCampaign}
            onClose={() => setIsCampaignOpen(false)}
          />
        </LazyPanel>
      )}
      {isTrophiesOpen && (
        <LazyPanel>
          <MedalsModal onClose={() => setIsTrophiesOpen(false)} />
        </LazyPanel>
      )}
    </div>
  );
}
