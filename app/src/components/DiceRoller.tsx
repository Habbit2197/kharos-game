import { useEffect, useId, useState } from 'react';
import { useT } from '../i18n/index.ts';

export interface DiceRollResult {
  readonly die1: number;
  readonly die2: number;
  readonly total: number;
  readonly rollId: number;
}

export interface DiceRollerProps {
  readonly roll: DiceRollResult | null;
  readonly isRolling: boolean;
  readonly canRoll: boolean;
  readonly onRoll: () => void;
}

const PIP_POSITIONS: Readonly<Record<number, readonly [number, number][]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

export type DieMotion = 'rolling' | 'landing' | 'still';

export function DieFace({
  value,
  motion,
  accent,
}: {
  readonly value: number;
  readonly motion: DieMotion;
  readonly accent?: 'red' | 'amber' | 'neutral';
}) {
  const gradientId = useId();
  const pips = PIP_POSITIONS[value] ?? PIP_POSITIONS[1];
  const pipColor =
    accent === 'red' ? '#dc2626' : value === 1 ? '#b91c1c' : '#0f172a';

  return (
    <svg
      viewBox="0 0 100 100"
      className={`die-svg is-${motion}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fffdf9" />
          <stop offset="100%" stopColor="#e7dcc4" />
        </linearGradient>
      </defs>
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="20"
        fill={`url(#${gradientId})`}
        stroke="#cbbba0"
        strokeWidth="3.5"
      />
      <rect
        x="9"
        y="9"
        width="82"
        height="82"
        rx="16"
        fill="none"
        stroke="rgba(255, 255, 255, 0.7)"
        strokeWidth="2"
      />
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r={value === 1 ? 11.5 : 8.8}
          fill={pipColor}
        />
      ))}
    </svg>
  );
}

export function DiceRoller({
  roll,
  isRolling,
  canRoll,
  onRoll,
}: DiceRollerProps) {
  const t = useT();
  const [previewDice, setPreviewDice] = useState<readonly [number, number]>([3, 4]);

  useEffect(() => {
    if (!isRolling) {
      return;
    }
    const interval = window.setInterval(() => {
      setPreviewDice([
        Math.floor(Math.random() * 6) + 1,
        Math.floor(Math.random() * 6) + 1,
      ]);
    }, 70);

    return () => {
      window.clearInterval(interval);
    };
  }, [isRolling]);

  // Every new roll lands with a bounce, also those of rivals and bots. The result that
  // was already on the table when the board appeared does not.
  const [initialRollId] = useState(roll?.rollId ?? null);
  const motion: DieMotion = isRolling
    ? 'rolling'
    : roll && roll.rollId !== initialRollId
      ? 'landing'
      : 'still';
  const rollKey = isRolling ? 'rolling' : (roll?.rollId ?? 'none');

  const die1 = isRolling ? previewDice[0] : (roll?.die1 ?? 1);
  const die2 = isRolling ? previewDice[1] : (roll?.die2 ?? 6);
  const total = isRolling ? die1 + die2 : (roll?.total ?? null);

  const tone =
    total === 6 || total === 8
      ? 'red'
      : total === 7
        ? 'amber'
        : 'neutral';

  return (
    <button
      type="button"
      className={`dice-roller ${isRolling ? 'is-rolling' : ''} ${canRoll ? 'can-roll' : ''}`}
      onClick={canRoll ? onRoll : undefined}
      disabled={!canRoll && !isRolling}
      aria-label={
        isRolling
          ? t.dice.rolling
          : roll
            ? t.dice.result(roll.die1, roll.die2, roll.total)
            : t.dice.roll
      }
      title={canRoll ? t.dice.tap : undefined}
    >
      <div className="dice-pair">
        <DieFace key={`a${rollKey}`} value={die1} motion={motion} accent={tone} />
        <DieFace key={`b${rollKey}`} value={die2} motion={motion} accent={tone} />
      </div>

      <div className={`dice-total-badge tone-${tone}`}>
        <span className="dice-total-label">
          {isRolling ? '...' : total !== null ? t.dice.total : t.dice.dice}
        </span>
        <strong className="dice-total-value">
          {isRolling ? '?' : total !== null ? total : '—'}
        </strong>
      </div>
    </button>
  );
}
