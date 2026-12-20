import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getNextPendingBotDiscarder,
  getNextPendingBotIsletChooser,
  respondBotDiscard,
  respondBotIsletChoice,
  stepBot,
} from '../core/botPlayer.ts';
import { CAPTAIN_ORDER } from '../core/captains.ts';
import { createGameState, SEAT_PRESETS } from '../core/gameEngine.ts';
import { generateBoard } from '../core/hexMath.ts';
import { TEAM_IDS } from '../core/teams.ts';
import type { BotLevel, GameState } from '../core/types.ts';
import { setLanguage } from './index.ts';
import { localizeMessage, MESSAGES, translateMessage } from './messages.ts';

const SOURCES = [
  'app/src/core/gameEngine.ts',
  'app/src/core/campaign.ts',
  'server/src/roomManager.ts',
  'server/src/index.ts',
  'app/src/hooks/useMultiplayerGame.ts',
  'app/src/utils/navigatorCode.ts',
];
const MANEUVERS: Readonly<Record<string, string>> = {
  knight: 'Vigía',
  road_building: 'Construcción de Rutas',
  year_of_plenty: 'Abundancia',
  monopoly: 'Monopolio',
  living_tide: 'Marea Viva',
  obsidian_vein: 'Filón de Obsidiana',
};
const LEVELS: readonly BotLevel[] = ['apprentice', 'navigator', 'strategist'];
const SPANISH = /[áéíóúñ¿¡«]|\b(el|la|los|las|de|del|que|con|para|una|su|PV|IA)\b/i;

/** The string literals of a source file, with `{}` where a template has a value. */
function readLiterals(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  const read = (start: number): number => {
    const quote = code[start];
    let text = '';
    let i = start + 1;
    while (code[i] !== quote) {
      if (quote === '`' && code.startsWith('${', i)) {
        const open = i + 2;
        let depth = 1;
        i = open;
        while (depth > 0) {
          if (code[i] === "'" || code[i] === '`') i = read(i);
          else {
            if (code[i] === '{') depth++;
            if (code[i] === '}') depth--;
            i++;
          }
        }
        const maneuver = /^MANEUVER_LABELS\.(\w+)$/.exec(code.slice(open, i - 1));
        text += maneuver ? MANEUVERS[maneuver[1]] : '{}';
      } else {
        text += code[i];
        i++;
      }
    }
    found.push(text);
    return i + 1;
  };
  for (let i = 0; i < code.length; ) i = code[i] === "'" || code[i] === '`' ? read(i) : i + 1;
  return found;
}

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

function playMatch(seed: number): Set<string> {
  const rng = seeded(seed);
  const seats = 2 + (seed % 5);
  const crew = SEAT_PRESETS.slice(0, seats).map((preset, i) => ({
    ...preset,
    name: `${preset.name} (IA)`,
    isBot: true,
    botLevel: LEVELS[(i + seed) % 3],
    captainId: CAPTAIN_ORDER[(i + seed) % CAPTAIN_ORDER.length],
  }));
  const isAlliance = (seats === 4 || seats === 6) && seed % 2 === 0;
  let state: GameState = createGameState(
    generateBoard(rng, (['fog', 'obsidian_isle', 'balanced'] as const)[seed % 3], seats > 4 ? 'large' : 'standard', seed % 4 === 0),
    isAlliance ? crew.map((seat, i) => ({ ...seat, teamId: TEAM_IDS[i % 2] })) : crew,
    10,
    rng,
  );
  const messages = new Set<string>();
  for (let i = 0; i < 20_000 && state.phase !== 'GAME_OVER'; i++) {
    const discarder = getNextPendingBotDiscarder(state);
    const chooser = getNextPendingBotIsletChooser(state);
    state = discarder
      ? respondBotDiscard(state, discarder.id)
      : chooser
        ? respondBotIsletChoice(state, chooser.id)
        : stepBot(state, rng);
    for (const entry of state.logs.slice(0, 6)) messages.add(entry.message);
    if (state.lastCaptainAbility) messages.add(state.lastCaptainAbility.message);
  }
  expect(state.phase).toBe('GAME_OVER');
  return messages;
}

afterEach(() => setLanguage('es'));

describe('messages of the match and the server', () => {
  it('have every sentence that the rules, the server and the connection can write', () => {
    const known = MESSAGES.map(([es]) => es.replace(/\{\w+\}/g, '{}'));
    for (const path of SOURCES) {
      const literals = readLiterals(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'))
        .map((text) => text.replace(/^\{\} (?=[A-Z])|\{\}$/g, '').replace('{} y {}', '{}').trim())
        .filter((text) => /[a-z] /.test(text) && /[.!)]$/.test(text) && /[A-ZÁÉÍÓÚ¡«{]/.test(text[0]))
        // For the console, and for nobody
        .filter((text) => !/^(Failed|Código incompleto|Número fuera|Gran Expedición|Catan authoritative|\{\} received)/.test(text));
      expect(literals.length, path).toBeGreaterThan(0);
      expect(literals.filter((text) => !known.some((es) => es.includes(text))), path).toEqual([]);
    }
  });

  it('keep the same holes in both languages', () => {
    const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const [es, en] of MESSAGES) {
      expect(holes(en), es).toEqual(holes(es));
      expect(en, es).not.toMatch(SPANISH);
    }
    expect(new Set(MESSAGES.map(([es]) => es)).size).toBe(MESSAGES.length);
  });

  it('are all translated in whole matches between bots', () => {
    const messages = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) for (const message of playMatch(seed)) messages.add(message);
    expect(messages.size).toBeGreaterThan(1000);
    expect([...messages].filter((message) => translateMessage(message) === null)).toEqual([]);
    const english = [...messages].map((message) => translateMessage(message)!.replaceAll('Sofía', ''));
    expect(english.filter((text) => SPANISH.test(text))).toEqual([]);
  });

  it('translate the words of the game and leave names alone', () => {
    const cases = [
      ['Tiró 8 (3 + 5) en Selva, Islote de Obsidiana. Se repartieron 2 carta(s). Eligen recurso: Teca, Mateo (IA).', 'Rolled 8 (3 + 5) on Jungle, Obsidian Islet. Cards dealt: 2. Choosing a resource: Teca, Mateo (AI).'],
      ['Descubrió Volcán (6) y aguas abiertas entre la niebla. Recibió Obsidiana.', 'Found Volcano (6) and open waters in the fog. Received Obsidian.'],
      ['Cedió 2 Teca + 1 Piedra Volcánica a La Cartógrafa.', 'Gave 2 Teak + 1 Volcanic Stone to La Cartógrafa.'],
      ['Propuso intercambio a todos los rivales: ofrece 1 Cáñamo por 1 Especias.', 'Proposed a trade to all rivals: offers 1 Hemp for 1 Spices.'],
      ['¡El Equipo Ámbar suma 16 PV y gana la partida!', 'Team Amber reaches 16 VP and wins the match!'],
      ['No existe ninguna sala con el código KXQZ.', 'There is no room with the code KXQZ.'],
      ['Pablo ha reclamado la plaza de Mateo (IA).', 'Pablo took over the seat of Mateo (AI).'],
      ['Cambio 2:1 en sus puertos', '2:1 trade at their docks'],
      ['Jugó Filón de Obsidiana en el volcán del 8: obtuvo 3 Obsidiana.', 'Played Obsidian Vein on the volcano of 8: got 3 Obsidian.'],
      ['Jugó Marea Viva: 2 Ficha(s) de Marea por sus aldeas y ciudadelas en la costa.', 'Played Spring Tide: 2 Tide Token(s) for their villages and citadels on the coast.'],
    ];
    for (const [es, en] of cases) expect(translateMessage(es)).toBe(en);
  });

  it('stay as they came in Spanish, and when nothing covers them', () => {
    expect(localizeMessage('Botó un Navío.')).toBe('Botó un Navío.');
    setLanguage('en');
    expect(localizeMessage('Botó un Navío.')).toBe('Launched a Ship.');
    expect(localizeMessage('Algo nuevo del servidor.')).toBe('Algo nuevo del servidor.');
  });
});
