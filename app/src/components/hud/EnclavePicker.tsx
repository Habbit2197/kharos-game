import { useEffect } from 'react';
import { getActivePlayer } from '../../core/gameEngine.ts';
import {
  ENCLAVE_TYPES,
  hasEnclave,
  isCoastalHex,
  isHexFortified,
} from '../../core/obsidianRules.ts';
import type { EnclaveType, GameState } from '../../core/types.ts';
import { Enclave3D } from '../board/BoardPieces.tsx';
import { GameIcon } from './GameIcons.tsx';
import { ENCLAVES } from '../../i18n/game.ts';
import { getT, useT } from '../../i18n/index.ts';

/** What the enclave would do on that very port, so that the spot weighs in the choice. */
function describeSite(state: GameState, vertexId: string, enclave: EnclaveType): string {
  const t = getT();
  const playerId = getActivePlayer(state).id;
  const hexIds = (state.board.verticesById[vertexId]?.adjacentHexIds ?? []).filter(
    (id) => !state.board.hexesById[id].isSea,
  );
  const tiles = (count: number) => (count === 1 ? t.enclavePicker.oneTile : t.enclavePicker.tiles(count));
  switch (enclave) {
    case 'market':
      return hasEnclave(state, playerId, 'market') ? t.enclavePicker.marketAgain : t.enclavePicker.market;
    case 'fortress': {
      const open = hexIds.filter((id) => !isHexFortified(state, id)).length;
      return open === 0 ? t.enclavePicker.fortressNone : t.enclavePicker.fortress(tiles(open));
    }
    case 'shipyard': {
      const coast = hexIds.filter(
        (id) => isCoastalHex(state.board, id) && state.board.hexesById[id].numberToken !== null,
      ).length;
      return coast > 0 ? t.enclavePicker.shipyard(tiles(coast)) : t.enclavePicker.shipyardNone;
    }
    case 'smugglers':
      return hasEnclave(state, playerId, 'smugglers') ? t.enclavePicker.smugglersAgain : t.enclavePicker.smugglers;
  }
}

/** «Islas de Obsidiana»: takes the place of the confirm bar when a port becomes a citadel. */
export function EnclavePicker({
  state,
  vertexId,
  color,
  onChoose,
  onCancel,
}: {
  readonly state: GameState;
  readonly vertexId: string;
  readonly color: string;
  readonly onChoose: (enclave: EnclaveType) => void;
  readonly onCancel: () => void;
}) {
  const t = useT();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <section className="enclave-picker" role="dialog" aria-labelledby="enclave-picker-title">
      <div className="modal-header">
        <h2 id="enclave-picker-title">{t.enclavePicker.title}</h2>
        <button type="button" className="log-close-btn" onClick={onCancel} aria-label={t.enclavePicker.cancel}>
          <GameIcon name="close" size={16} />
        </button>
      </div>
      <div className="enclave-options">
        {ENCLAVE_TYPES.map((enclave) => (
          <button
            key={enclave}
            type="button"
            className="enclave-option"
            data-enclave={enclave}
            onClick={() => onChoose(enclave)}
          >
            <svg viewBox="-19 -28 38 42" width="54" height="60" aria-hidden="true">
              <Enclave3D enclave={enclave} color={color} hexSize={64} ghost />
            </svg>
            <span className="enclave-text">
              <strong>{ENCLAVES[enclave].name}</strong>
              <span>{ENCLAVES[enclave].effect}</span>
              <small>{describeSite(state, vertexId, enclave)}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
