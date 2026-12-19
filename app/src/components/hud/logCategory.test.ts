import { describe, expect, it } from 'vitest';
import {
  getNextPendingBotDiscarder,
  getNextPendingBotIsletChooser,
  respondBotDiscard,
  respondBotIsletChoice,
  stepBot,
} from '../../core/botPlayer.ts';
import { createGameState, SEAT_PRESETS } from '../../core/gameEngine.ts';
import { getBoardSize, MAP_MODES } from '../../core/gameOptions.ts';
import { generateBoard } from '../../core/hexMath.ts';
import { getLogCategory } from './logCategory.ts';

describe('voyage log', () => {
  it('classifies the trickier engine messages', () => {
    expect(getLogCategory('Tiró 7 (3 + 4). Debe mover el corsario.')).toBe('roll');
    expect(getLogCategory('Jugó Vigía. Debe mover el corsario.')).toBe('card');
    expect(getLogCategory('Descartó 4 carta(s). El corsario puede zarpar.')).toBe('corsair');
    expect(getLogCategory('El Vigía robó 1 Teca a Mateo.')).toBe('corsair');
    expect(getLogCategory('Reclama la Ruta Comercial Más Larga (5 tramos, +2 PV).')).toBe('honour');
    expect(getLogCategory('Aceptó el intercambio con Elena (1 Teca ↔ 1 Especias).')).toBe('trade');
    expect(getLogCategory('Descubrió Volcán (8) entre la niebla. Recibió Obsidiana.')).toBe('build');
    expect(getLogCategory('Botó un Navío.')).toBe('build');
    expect(getLogCategory('Cedió 1 Teca a Elena.')).toBe('trade');
    expect(getLogCategory('¡El Equipo Ámbar suma 16 PV y gana la partida!')).toBe('honour');
    expect(getLogCategory('Eligió 1 Teca en su Islote de Obsidiana.')).toBe('roll');
    expect(getLogCategory('Movió el Buque Corsario a otras aguas.')).toBe('corsair');
    expect(getLogCategory('Amplió una Aldea a Fortaleza Costera (+1 PV).')).toBe('build');
    expect(getLogCategory('Terminó su turno. Turno de Mateo.')).toBeNull();
    expect(getLogCategory('Cambia la marea: Bloqueo de Corsarios. Cambiar cuesta más.')).toBeNull();
  });

  it('leaves nothing but turn changes unclassified in real matches', () => {
    const unknown = new Set<string>();
    for (let match = 0; match < 12; match++) {
      const seats = match % 2 === 0 ? 4 : 6;
      let state = createGameState(
        generateBoard(
          Math.random,
          MAP_MODES[(match >> 1) % MAP_MODES.length],
          getBoardSize(seats),
          match >= 8,
        ),
        SEAT_PRESETS.slice(0, seats).map((p) => ({ ...p, isBot: true })),
        10,
        undefined,
        match % 3 === 0 ? 'classic' : 'obsidian',
      );
      for (let i = 0; i < 4000 && state.phase !== 'GAME_OVER'; i++) {
        const bot = getNextPendingBotDiscarder(state);
        const chooser = getNextPendingBotIsletChooser(state);
        state = bot
          ? respondBotDiscard(state, bot.id)
          : chooser
            ? respondBotIsletChoice(state, chooser.id)
            : stepBot(state);
        for (const { message } of state.logs.slice(0, 4)) {
          if (getLogCategory(message) === null && !/^(Terminó su turno|Dejó las herramientas|Comienza la|Cambia la marea)/.test(message)) {
            unknown.add(message);
          }
        }
      }
    }
    expect([...unknown]).toEqual([]);
  });
});
