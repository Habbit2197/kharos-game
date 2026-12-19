import { memo } from 'react';
import { getProbabilityPips, isRedNumber } from '../../core/hexMath.ts';
import { ResourceIcon } from '../ResourceIcon.tsx';
import { RESOURCE_META } from '../resourceMeta.ts';
import type { EnclaveType } from '../../core/types.ts';
import { useT } from '../../i18n/index.ts';
import type { PortGeo } from './boardGeometry.ts';

/**
 * Physical 2.5D pieces. Each one is drawn around its anchor (vertex, edge
 * midpoint or hex centre) in "piece units" scaled by `k = hexSize / 64`.
 * Shadows fall down-right, matching the board lighting.
 */

/** Shared <defs> used by pieces, tokens and ports. */
export const PieceDefs = memo(function PieceDefs() {
  return (
    <>
      <radialGradient id="ob-soft-shadow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#05070c" stopOpacity="0.55" />
        <stop offset="70%" stopColor="#05070c" stopOpacity="0.22" />
        <stop offset="100%" stopColor="#05070c" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="ob-gloss" x1="0" y1="0" x2="0.7" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
        <stop offset="45%" stopColor="#ffffff" stopOpacity="0.08" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="ob-token-face" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#e9dcc1" />
        <stop offset="45%" stopColor="#e2d3b5" />
        <stop offset="100%" stopColor="#cbb48a" />
      </linearGradient>
      <radialGradient id="ob-token-aura" cx="50%" cy="50%" r="50%">
        <stop offset="55%" stopColor="#b3122b" stopOpacity="0.5" />
        <stop offset="100%" stopColor="#b3122b" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="ob-hull" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#5b3a22" />
        <stop offset="100%" stopColor="#24150b" />
      </linearGradient>
      <linearGradient id="ob-sail-crimson" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#c23845" />
        <stop offset="100%" stopColor="#6e1520" />
      </linearGradient>
      <linearGradient id="ob-sail-black" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#4a4a58" />
        <stop offset="100%" stopColor="#14141c" />
      </linearGradient>
      <linearGradient id="ob-canvas" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#e6d8bb" />
        <stop offset="100%" stopColor="#c4ad82" />
      </linearGradient>
      <linearGradient id="ob-plank" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#b98551" />
        <stop offset="100%" stopColor="#7d5430" />
      </linearGradient>
    </>
  );
});

/* -------------------------------------------------------------------------- */
/* Number token                                                               */
/* -------------------------------------------------------------------------- */

export const NumberToken = memo(function NumberToken({
  token,
  hexSize,
}: {
  readonly token: number;
  readonly hexSize: number;
}) {
  const red = isRedNumber(token);
  const pips = getProbabilityPips(token);
  const radius = hexSize * 0.3;
  const pipRadius = Math.max(1.5, hexSize * 0.026);
  const pipSpacing = Math.max(4, hexSize * 0.07);
  const pipStartX = -((pips - 1) * pipSpacing) / 2;
  const ink = red ? '#8f0f24' : '#23170d';
  const thickness = hexSize * 0.035;

  return (
    <g pointerEvents="none">
      {red && <circle r={radius * 1.55} fill="url(#ob-token-aura)" />}
      <ellipse
        cx={hexSize * 0.045}
        cy={hexSize * 0.07}
        rx={radius * 1.08}
        ry={radius * 1.02}
        fill="url(#ob-soft-shadow)"
      />
      {/* Cardboard edge */}
      <circle cy={thickness} r={radius} fill="#6f4424" />
      <circle r={radius} fill="url(#ob-token-face)" stroke={red ? '#8d1024' : '#9a5f35'} strokeWidth="1.6" />
      <circle r={radius - 2.6} fill="none" stroke={red ? '#8f0f24' : '#7d4a27'} strokeOpacity="0.45" strokeWidth="0.8" />
      <path
        d={`M ${-radius * 0.62} ${-radius * 0.5} A ${radius * 0.82} ${radius * 0.82} 0 0 1 ${radius * 0.62} ${-radius * 0.5}`}
        fill="none"
        stroke="#fff3d6"
        strokeOpacity="0.5"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <text
        y={-radius * 0.1}
        textAnchor="middle"
        dominantBaseline="central"
        fill={ink}
        fontSize={hexSize * (red ? 0.3 : 0.27)}
        fontWeight={800}
        fontFamily="'Cormorant Garamond', 'Iowan Old Style', Georgia, serif"
      >
        {token}
      </text>
      <g transform={`translate(0 ${radius * 0.5})`}>
        {Array.from({ length: pips }, (_, idx) => (
          <circle key={idx} cx={pipStartX + idx * pipSpacing} r={pipRadius} fill={ink} />
        ))}
      </g>
    </g>
  );
});

/* -------------------------------------------------------------------------- */
/* Ports: wooden pier + sail banner with the exchange rate                    */
/* -------------------------------------------------------------------------- */

export const PortDock = memo(function PortDock({
  port,
  hexSize,
}: {
  readonly port: PortGeo;
  readonly hexSize: number;
}) {
  const t = useT();
  const k = hexSize / 64;
  const { a, b, bx, by, nx, ny } = port;
  const meta = port.resource ? RESOURCE_META[port.resource] : null;
  const angle = (Math.atan2(ny, nx) * 180) / Math.PI;
  // Planks from each coast vertex to the dock platform.
  const walkway = (from: { x: number; y: number }, key: string) => {
    const len = Math.hypot(bx - from.x, by - from.y);
    const ang = (Math.atan2(by - from.y, bx - from.x) * 180) / Math.PI;
    const planks = Math.max(3, Math.floor(len / (5.2 * k)));
    return (
      <g key={key} transform={`translate(${from.x} ${from.y}) rotate(${ang})`}>
        <rect x={1.5 * k} y={1.5 * k} width={len} height={6 * k} rx={1.2 * k} fill="#06121c" opacity="0.35" />
        {[0.25, 0.75].map((t) => (
          <rect key={t} x={len * t - 1.1 * k} y={-0.5 * k} width={2.2 * k} height={6.6 * k} fill="#3a2616" />
        ))}
        <rect x="0" y={-3 * k} width={len} height={6 * k} rx={1 * k} fill="#5c3c22" />
        {Array.from({ length: planks }, (_, i) => (
          <rect
            key={i}
            x={(i * len) / planks + 0.4 * k}
            y={-3 * k}
            width={len / planks - 0.8 * k}
            height={6 * k}
            fill="url(#ob-plank)"
          />
        ))}
      </g>
    );
  };

  const sailW = 27 * k;
  const sailH = 32 * k;
  const ratioColor = port.ratio === 2 ? '#7a1b12' : '#2a2014';

  return (
    <g pointerEvents="none">
      {walkway(a, 'a')}
      {walkway(b, 'b')}
      {/* Dock platform */}
      <g transform={`translate(${bx} ${by}) rotate(${angle})`}>
        <rect x={-6 * k} y={-7 * k} width={14 * k} height={14 * k} rx={1.5 * k} fill="#06121c" opacity="0.35" transform={`translate(${2 * k} ${2.5 * k})`} />
        <rect x={-7 * k} y={-7 * k} width={14 * k} height={14 * k} rx={1.5 * k} fill="#5c3c22" />
        {[-4.6, -1.5, 1.6, 4.7].map((y) => (
          <rect key={y} x={-6.4 * k} y={(y - 1.3) * k} width={12.8 * k} height={2.6 * k} fill="url(#ob-plank)" />
        ))}
        {[[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([x, y]) => (
          <circle key={`${x}${y}`} cx={x * k} cy={y * k} r={1.7 * k} fill="#2e1d10" stroke="#c9a253" strokeWidth={0.5 * k} />
        ))}
      </g>
      {/* Mast + sail banner, always upright so the rate stays readable */}
      <g transform={`translate(${bx} ${by})`}>
        <ellipse cx={4 * k} cy={1.5 * k} rx={5 * k} ry={1.6 * k} fill="#05070c" opacity="0.3" />
        <line x1="0" y1={2 * k} x2="0" y2={-sailH - 6 * k} stroke="#3b2414" strokeWidth={1.8 * k} strokeLinecap="round" />
        <path
          d={`M${1 * k} ${-sailH - 4 * k} Q${sailW * 0.62} ${-sailH - 6 * k} ${sailW} ${-sailH - 3 * k} L${sailW} ${-5 * k} Q${sailW * 0.6} ${-7.5 * k} ${1 * k} ${-4 * k} Z`}
          fill={meta ? meta.bg.replace(/[\d.]+\)$/, '1)') : 'url(#ob-canvas)'}
          stroke="#2a1a0e"
          strokeWidth={0.8 * k}
          transform={`translate(${-sailW * 0.5} 0)`}
        />
        <path
          d={`M${1 * k} ${-sailH - 4 * k} Q${sailW * 0.62} ${-sailH - 6 * k} ${sailW} ${-sailH - 3 * k}`}
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.45"
          strokeWidth={0.8 * k}
          transform={`translate(${-sailW * 0.5} 0)`}
        />
        {/* Pennant */}
        <path d={`M0 ${-sailH - 6 * k} l${7 * k} ${1.6 * k} l${-7 * k} ${1.8 * k} Z`} fill={meta ? meta.color : '#c9a253'} />
        <g transform={`translate(${0.5 * k} ${-sailH * 0.5 - 6 * k})`}>
          {meta ? (
            <>
              <rect x={-sailW * 0.42} y={-sailH * 0.42} width={sailW * 0.84} height={sailH * 0.86} rx={2 * k} fill="#e2d3b5" opacity="0.95" />
              <g transform={`translate(${-8.5 * k} ${-sailH * 0.4})`}>
                <ResourceIcon resource={port.resource!} size={17 * k} />
              </g>
              <text
                y={sailH * 0.24}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ratioColor}
                fontSize={12 * k}
                fontWeight={800}
                fontFamily="'Cormorant Garamond', Georgia, serif"
              >
                2:1
              </text>
            </>
          ) : (
            <>
              <text
                y={-1 * k}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ratioColor}
                fontSize={13 * k}
                fontWeight={800}
                fontFamily="'Cormorant Garamond', Georgia, serif"
              >
                3:1
              </text>
              <text y={9.5 * k} textAnchor="middle" dominantBaseline="central" fill="#6b5a3e" fontSize={5.4 * k} fontWeight={700} letterSpacing={0.4 * k}>
                {t.trade.any.toUpperCase()}
              </text>
            </>
          )}
        </g>
      </g>
    </g>
  );
});

/* -------------------------------------------------------------------------- */
/* Player pieces                                                              */
/* -------------------------------------------------------------------------- */

export const Road3D = memo(function Road3D({
  x1,
  y1,
  x2,
  y2,
  color,
  hexSize,
  ghost = false,
}: {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly color: string;
  readonly hexSize: number;
  readonly ghost?: boolean;
}) {
  const k = hexSize / 64;
  // Shorten so the beam sits between the vertices without covering buildings.
  const t = 0.16;
  const ax = x1 + (x2 - x1) * t;
  const ay = y1 + (y2 - y1) * t;
  const bx = x2 - (x2 - x1) * t;
  const by = y2 - (y2 - y1) * t;
  const width = 6.4 * k;
  const thick = 3 * k;
  const line = (dx: number, dy: number, stroke: string, w: number, opacity = 1) => (
    <line
      x1={ax + dx}
      y1={ay + dy}
      x2={bx + dx}
      y2={by + dy}
      stroke={stroke}
      strokeWidth={w}
      strokeLinecap="round"
      opacity={opacity}
    />
  );
  return (
    <g pointerEvents="none">
      {!ghost && <g className="piece-shadow-drop">{line(3.4 * k, 5 * k, '#05070c', width + 1.5 * k, 0.4)}</g>}
      <g className={ghost ? undefined : 'piece-drop'}>
        {line(0, thick, color, width)}
        {line(0, thick, '#000000', width, 0.42)}
        {line(0, 0, '#0b0f17', width + 1.2 * k, 0.9)}
        {line(0, -0.4 * k, color, width)}
        {line(0, -1.6 * k, '#ffffff', 1.6 * k, 0.55)}
        {line(0, 1.4 * k, '#000000', 0.7 * k, 0.25)}
      </g>
    </g>
  );
});

/** «Rutas y Corsarios»: a small ship with the sail of its owner, sailing along a water edge. */
export const Ship3D = memo(function Ship3D({
  x1,
  y1,
  x2,
  y2,
  color,
  hexSize,
  ghost = false,
}: {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly color: string;
  readonly hexSize: number;
  readonly ghost?: boolean;
}) {
  const k = hexSize / 64;
  const at = (t: number) => ({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
  const from = at(0.14);
  const to = at(0.86);
  const wake = (stroke: string, width: number) => (
    <line
      x1={from.x}
      y1={from.y}
      x2={to.x}
      y2={to.y}
      stroke={stroke}
      strokeWidth={width * k}
      strokeLinecap="round"
      strokeDasharray={`${4 * k} ${5 * k}`}
    />
  );
  return (
    <g pointerEvents="none">
      {/* Course: keeps the line readable when several ships follow one another */}
      {wake('#0b0f17', 5.5)}
      {wake(color, 3.4)}
      <g transform={`translate(${(x1 + x2) / 2} ${(y1 + y2) / 2}) scale(${k})`}>
        {!ghost && <PieceShadow k={1} rx={14} ry={5} impact="ripple" />}
        <g className={ghost ? undefined : 'piece-drop'}>
          <path d="M-12 3H12Q9 10 3 10H-5Q-10 9.500-12 3Z" fill="url(#ob-hull)" stroke="#0b0705" strokeWidth="0.9" />
          <path d="M-12 3H12L11.300 5H-11.300Z" fill="#8a5a32" />
          <line x1="-1" y1="3" x2="-1" y2="-16" stroke="#3b2414" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M0.500 -15Q11 -9 10 0.500H0.500Z" fill={color} stroke="#0b0f17" strokeWidth="0.900" strokeLinejoin="round" />
          <path d="M-2.500 -13Q-9 -6 -9.500 0.500H-2.500Z" fill={color} stroke="#0b0f17" strokeWidth="0.900" strokeLinejoin="round" />
          <path d="M-2.500 -13Q-9 -6 -9.500 0.500H-2.500Z" fill="#fff" opacity="0.3" />
        </g>
      </g>
    </g>
  );
});

/** Shadow of a piece, plus the ring of dust (or water) that its landing raises once. */
function PieceShadow({
  k,
  rx,
  ry,
  impact = 'dust',
}: {
  readonly k: number;
  readonly rx: number;
  readonly ry: number;
  readonly impact?: 'dust' | 'ripple';
}) {
  return (
    <>
      <g className="piece-shadow-drop">
        <ellipse cx={4 * k} cy={6.5 * k} rx={rx * k} ry={ry * k} fill="url(#ob-soft-shadow)" />
      </g>
      <ellipse
        className="piece-impact"
        cy={6.5 * k}
        rx={rx * k}
        ry={ry * k}
        fill="none"
        stroke={impact === 'ripple' ? '#dff3f1' : '#e2d3b5'}
        strokeWidth={1.8 * k}
      />
    </>
  );
}

export const Settlement3D = memo(function Settlement3D({
  color,
  hexSize,
  ghost = false,
}: {
  readonly color: string;
  readonly hexSize: number;
  readonly ghost?: boolean;
}) {
  const k = hexSize / 64;
  return (
    <g pointerEvents="none" transform={`scale(${k})`}>
      {!ghost && <PieceShadow k={1} rx={13} ry={5} />}
      <g className={ghost ? undefined : 'piece-drop'}>
        {/* Base plinth */}
        <polygon points="-10,6 0,10 10,5.5 0,1.5" fill="#0b0f17" opacity="0.85" />
        {/* Shaded right wall */}
        <polygon points="0,8 9,4 9,-3 0,1" fill={color} />
        <polygon points="0,8 9,4 9,-3 0,1" fill="#000" opacity="0.38" />
        {/* Lit front wall */}
        <polygon points="-9,4 0,8 0,1 -9,-3" fill={color} />
        <polygon points="-9,4 0,8 0,1 -9,-3" fill="#fff" opacity="0.1" />
        {/* Door + window glow */}
        <path d="M-5.6 6.4 L-5.6 3 Q-4.4 1.8 -3.2 3 L-3.2 7.3 Z" fill="#1a0f07" opacity="0.8" />
        <rect className="piece-window" x="3.2" y="0.6" width="2.4" height="2.4" fill="#ffd98a" opacity="0.85" transform="skewY(-24)" />
        {/* Roof: lit slope + shaded slope */}
        <polygon points="-10.2,-3 -3.2,-12 0.8,-10.4 0,1" fill={color} />
        <polygon points="-10.2,-3 -3.2,-12 0.8,-10.4 0,1" fill="url(#ob-gloss)" />
        <polygon points="0,1 0.8,-10.4 10,-3.6 9,-3" fill={color} />
        <polygon points="0,1 0.8,-10.4 10,-3.6 9,-3" fill="#000" opacity="0.25" />
        <line x1="-3.2" y1="-12" x2="0.8" y2="-10.4" stroke="#fff" strokeOpacity="0.7" strokeWidth="0.9" strokeLinecap="round" />
        {/* Chimney */}
        <polygon points="4,-8 6,-8.8 6,-12.4 4,-11.6" fill={color} />
        <polygon points="4,-8 6,-8.8 6,-12.4 4,-11.6" fill="#000" opacity="0.3" />
        {/* Outline for legibility on any biome */}
        <path d="M-10.2 -3 L-3.2 -12 L0.8 -10.4 L10 -3.6 L9 4 L0 8 L-9 4 Z" fill="none" stroke="#0b0f17" strokeWidth="0.9" strokeLinejoin="round" opacity="0.8" />
      </g>
    </g>
  );
});

export const City3D = memo(function City3D({
  color,
  hexSize,
  ghost = false,
}: {
  readonly color: string;
  readonly hexSize: number;
  readonly ghost?: boolean;
}) {
  const k = hexSize / 64;
  return (
    <g pointerEvents="none" transform={`scale(${k})`}>
      {!ghost && <PieceShadow k={1} rx={17} ry={6} />}
      <g className={ghost ? undefined : 'piece-drop'}>
        <polygon points="-13,7 1,12 14,6 0,2" fill="#0b0f17" opacity="0.85" />
        {/* Hall: right (shaded) and front (lit) */}
        <polygon points="1,10 13,5 13,-3 1,2" fill={color} />
        <polygon points="1,10 13,5 13,-3 1,2" fill="#000" opacity="0.38" />
        <polygon points="-12,5 1,10 1,2 -12,-3" fill={color} />
        <polygon points="-12,5 1,10 1,2 -12,-3" fill="#fff" opacity="0.1" />
        <polygon points="-12,-3 -5,-9 13,-3 1,2" fill={color} />
        <polygon points="-12,-3 -5,-9 13,-3 1,2" fill="url(#ob-gloss)" />
        <polygon points="-5,-9 7,-5 13,-3" fill="#000" opacity="0.18" />
        {/* Windows */}
        {[-9, -5.4].map((x) => (
          <rect key={x} className="piece-window" x={x} y="4" width="2" height="2.6" fill="#ffd98a" opacity="0.9" transform="skewY(21)" />
        ))}
        {/* Tower */}
        <polygon points="-3,-1 3,-3.4 3,-17 -3,-14.6" fill={color} />
        <polygon points="-3,-1 3,-3.4 3,-17 -3,-14.6" fill="#fff" opacity="0.08" />
        <polygon points="3,-3.4 6.5,-1.6 6.5,-15.2 3,-17" fill={color} />
        <polygon points="3,-3.4 6.5,-1.6 6.5,-15.2 3,-17" fill="#000" opacity="0.38" />
        {/* Crenellations */}
        <path d="M-3 -14.6 L-3 -16.6 L-1.2 -17.3 L-1.2 -15.3 L0.6 -16 L0.6 -18 L3 -19 L3 -17 L6.5 -15.2 L6.5 -17.2" fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
        <rect className="piece-window" x="-0.8" y="-11" width="1.8" height="2.6" fill="#ffd98a" opacity="0.9" transform="skewY(-21)" />
        {/* Banner in the player colour */}
        <line x1="1.8" y1="-18.6" x2="1.8" y2="-27" stroke="#2a1a0e" strokeWidth="0.9" />
        <path d="M1.8 -27 L9 -25.3 L1.8 -23.4 Z" fill={color} stroke="#0b0f17" strokeWidth="0.5" />
        <path d="M-12 -3 L-5 -9 L13 -3 L13 5 L1 10 L-12 5 Z" fill="none" stroke="#0b0f17" strokeWidth="0.9" strokeLinejoin="round" opacity="0.8" />
      </g>
    </g>
  );
});

/** Trading hall: a striped awning over the stalls and a gold coin on the roof. */
function MarketArt({ color }: { readonly color: string }) {
  return (
    <>
      <polygon points="-15,7 1,13 15,6 0,1" fill="#0b0f17" opacity="0.85" />
      <polygon points="1,11 14,5 14,-4 1,1" fill={color} />
      <polygon points="1,11 14,5 14,-4 1,1" fill="#000" opacity="0.38" />
      <polygon points="-13,5 1,11 1,1 -13,-5" fill={color} />
      {/* Open stall with its goods */}
      <polygon className="piece-window is-dim" points="-11,4.800 -1,9 -1,4.500 -11,0.300" fill="#1a0f07" opacity="0.85" />
      {[['-9', '3.700', '#e0a53a'], ['-6', '5', '#c23845'], ['-3', '6.200', '#5f9e6e']].map(([cx, cy, fill]) => (
        <circle key={cx} cx={cx} cy={cy} r="1.500" fill={fill} />
      ))}
      <rect className="piece-window" x="5" y="3.800" width="5" height="3" fill="#ffd98a" opacity="0.85" transform="skewY(-24) translate(0 2.500)" />
      {/* Roof */}
      <polygon points="-13,-5 -4,-13 14,-4 1,1" fill={color} />
      <polygon points="-13,-5 -4,-13 14,-4 1,1" fill="url(#ob-gloss)" />
      {/* Awning: cream and player stripes */}
      {[0, 1, 2, 3, 4].map((i) => (
        <polygon
          key={i}
          points="-14.500,-3.500 -11.600,-2.260 -13,2.200 -15.900,1"
          fill={i % 2 === 0 ? '#fbf2dc' : color}
          stroke="#0b0f17"
          strokeWidth="0.400"
          transform={`translate(${i * 2.9} ${i * 1.24})`}
        />
      ))}
      {/* Coin */}
      <circle cx="2" cy="-13.500" r="5.600" fill="#7d5f2a" />
      <circle cx="1.500" cy="-14" r="5.400" fill="#f0c65a" stroke="#0b0f17" strokeWidth="0.800" />
      <circle cx="1.500" cy="-14" r="3.700" fill="none" stroke="#8d6a1f" strokeWidth="0.800" />
      <path d="M1.500 -16.200V-11.800 M-0.200 -14.900H3.200" stroke="#8d6a1f" strokeWidth="1.100" strokeLinecap="round" />
      <path d="M-13 -5 L-4 -13 L14 -4 L14 5 L1 11 L-13 5 Z" fill="none" stroke="#0b0f17" strokeWidth="0.900" strokeLinejoin="round" opacity="0.8" />
    </>
  );
}

/** Two stone towers, a curtain wall with the gate, and the shield of its owner. */
function FortressArt({ color }: { readonly color: string }) {
  const tower = (x: number, y: number) => (
    <g transform={`translate(${x} ${y})`}>
      <polygon points="-5,4 0,6 0,-14 -5,-16" fill="#b9ab90" />
      <polygon points="0,6 5,4 5,-16 0,-14" fill="#6f6552" />
      <path d="M-6 -15V-20L-3.800 -19.200V-17.500L-1.600 -16.700V-18.500L0 -17.900L1.600 -18.500V-16.700L3.800 -17.500V-19.200L6 -20V-15L0 -12.600Z" fill={color} stroke="#0b0f17" strokeWidth="0.700" strokeLinejoin="round" />
      <path className="piece-loophole" d="M-2.500 -9.500V-6" stroke="#1a0f07" strokeWidth="1.300" strokeLinecap="round" />
      <path d="M-5 4 0 6 5 4V-15 M-5 4V-15" fill="none" stroke="#0b0f17" strokeWidth="0.800" strokeLinejoin="round" />
    </g>
  );
  return (
    <>
      <polygon points="-16,6 0,13 16,6 0,0" fill="#0b0f17" opacity="0.85" />
      <polygon points="-10,4 0,8 10,4 10,-7 0,-3 -10,-7" fill="#a2947a" stroke="#0b0f17" strokeWidth="0.800" strokeLinejoin="round" />
      <polygon points="0,8 10,4 10,-7 0,-3" fill="#000" opacity="0.22" />
      {tower(-10, 3)}
      {tower(10, 3)}
      <path d="M-6 -5.500 H6 V1.500 Q6 8 0 11 Q-6 8 -6 1.500 Z" fill={color} stroke="#0b0f17" strokeWidth="1" strokeLinejoin="round" />
      <path d="M-6 -5.500 H0 V11 Q-6 8 -6 1.500 Z" fill="#fff" opacity="0.2" />
      <path d="M0 -3.500V8 M-4 0.500H4" stroke="#fbf2dc" strokeWidth="1.500" strokeLinecap="round" />
    </>
  );
}

/** A hull on the slipway, under a wooden crane, beside the shed of the carpenters. */
function ShipyardArt({ color }: { readonly color: string }) {
  return (
    <>
      <polygon points="-17,6 0,13 17,6 0,0" fill="#0b0f17" opacity="0.85" />
      {/* Shed */}
      <polygon points="-14,3 -5,7 -5,-3 -14,-7" fill={color} />
      <polygon points="-5,7 1,4.500 1,-5.500 -5,-3" fill={color} />
      <polygon points="-5,7 1,4.500 1,-5.500 -5,-3" fill="#000" opacity="0.38" />
      <polygon points="-15,-7 -9,-14 -1,-11 -5,-2.800" fill={color} />
      <polygon points="-15,-7 -9,-14 -1,-11 -5,-2.800" fill="url(#ob-gloss)" />
      <polygon points="-5,-2.800 -1,-11 2,-5.500" fill={color} />
      <polygon points="-5,-2.800 -1,-11 2,-5.500" fill="#000" opacity="0.3" />
      <path d="M-15 -7 L-9 -14 L-1 -11 L2 -5.500 L1 4.500 L-5 7 L-14 3 Z" fill="none" stroke="#0b0f17" strokeWidth="0.900" strokeLinejoin="round" opacity="0.8" />
      <polygon className="piece-window" points="-12,3.800 -8,5.600 -8,0 -12,-1.800" fill="#1a0f07" opacity="0.8" />
      {/* Crane */}
      <path d="M11 4V-22 M11 -22L-1 -17 M11 -15L4 -19" stroke="#0b0f17" strokeWidth="3.200" strokeLinecap="round" />
      <path d="M11 4V-22 M11 -22L-1 -17 M11 -15L4 -19" stroke="#a8743f" strokeWidth="1.800" strokeLinecap="round" />
      <path d="M0.500 -17.500V-8" stroke="#e9d6a2" strokeWidth="0.700" />
      {/* Hull on its props */}
      <path d="M0 8V11.500 M8 8V11.500" stroke="#a8743f" strokeWidth="1.600" strokeLinecap="round" />
      <path d="M-7 1H17Q14.500 9.500 8 9.500H0Q-5.500 9 -7 1Z" fill="url(#ob-hull)" stroke="#0b0705" strokeWidth="0.900" />
      <path d="M-7 1H17L16.200 3.600H-6.200Z" fill={color} stroke="#0b0705" strokeWidth="0.500" />
      <path d="M0 4V9 M4.500 4V9.300 M9 4V9" stroke="#c9a253" strokeWidth="0.700" />
    </>
  );
}

/** A cave in the cliffs with its hidden landing: barrels, a lantern and the flag of the owner. */
function SmugglersArt({ color }: { readonly color: string }) {
  return (
    <>
      <polygon points="-17,6 0,13 17,6 0,0" fill="#0b0f17" opacity="0.85" />
      {/* Rock */}
      <path d="M-15 7 Q-16 -6 -8 -12 Q0 -17 8 -12 Q16 -6 15 7 L0 12 Z" fill="#5d5346" stroke="#0b0f17" strokeWidth="0.900" strokeLinejoin="round" />
      <path d="M0 12 L15 7 Q16 -6 8 -12 Q4 -14.500 0 -14.600 Z" fill="#000" opacity="0.28" />
      <path d="M-11 -6 Q-6 -10 -2 -9 M4 -11 Q8 -9 10 -5" fill="none" stroke="#8a7e6c" strokeWidth="0.900" strokeLinecap="round" />
      {/* Cave mouth */}
      <path d="M-6 9.500 V1.500 Q-6 -5 0 -5 Q6 -5 6 1.500 V8 Z" fill="#120b06" stroke="#0b0f17" strokeWidth="0.800" />
      <circle className="piece-window" cx="0" cy="1" r="1.500" fill="#fbbf24" opacity="0.9" />
      {/* Barrels */}
      <g transform="translate(-10 6)">
        <rect x="-2.600" y="-4.600" width="5.200" height="6" rx="1.600" fill="#8a5a32" stroke="#2a1a0e" strokeWidth="0.600" />
        <path d="M-2.600 -2.600H2.600 M-2.600 -0.400H2.600" stroke="#c9a253" strokeWidth="0.600" />
      </g>
      <g transform="translate(10.500 5)">
        <rect x="-2.300" y="-4" width="4.600" height="5.200" rx="1.400" fill="#7a4e2a" stroke="#2a1a0e" strokeWidth="0.600" />
        <path d="M-2.300 -2.200H2.300" stroke="#c9a253" strokeWidth="0.600" />
      </g>
      {/* Flag of the owner on the top of the rock */}
      <path d="M0 -14.500 V-25" stroke="#2a1a0e" strokeWidth="1.200" strokeLinecap="round" />
      <path d="M0.400 -25 L9 -22.500 L0.400 -19.600 Z" fill={color} stroke="#0b0f17" strokeWidth="0.700" strokeLinejoin="round" />
    </>
  );
}

const ENCLAVE_ART = { market: MarketArt, fortress: FortressArt, shipyard: ShipyardArt, smugglers: SmugglersArt } as const;

/** Citadel of «Islas de Obsidiana», with the silhouette of its trade. */
export const Enclave3D = memo(function Enclave3D({
  enclave,
  color,
  hexSize,
  ghost = false,
}: {
  readonly enclave: EnclaveType;
  readonly color: string;
  readonly hexSize: number;
  readonly ghost?: boolean;
}) {
  const Art = ENCLAVE_ART[enclave];
  return (
    <g pointerEvents="none" transform={`scale(${hexSize / 64})`} data-enclave-piece={enclave}>
      {!ghost && <PieceShadow k={1} rx={18} ry={6} />}
      <g className={ghost ? undefined : 'piece-drop'}>
        <Art color={color} />
      </g>
    </g>
  );
});

export const Corsair3D = memo(function Corsair3D({
  hexSize,
  isPirate = false,
}: {
  readonly hexSize: number;
  /** The Buque Corsario sails under black canvas. */
  readonly isPirate?: boolean;
}) {
  const k = hexSize / 60;
  const sail = isPirate ? 'url(#ob-sail-black)' : 'url(#ob-sail-crimson)';
  return (
    <g pointerEvents="none" transform={`scale(${k})`}>
      <g className="piece-shadow-drop">
        <ellipse cx="5" cy="13" rx="19" ry="6" fill="url(#ob-soft-shadow)" />
      </g>
      <g className="piece-drop">
        {/* Hull with lit port side and shaded starboard */}
        <path d="M-17 3 Q-14 12 -2 13 Q12 12 17 1 L2 4 Z" fill="url(#ob-hull)" stroke="#0b0705" strokeWidth="0.9" />
        <path d="M-17 3 Q-14 12 -2 13 L-2 6 Z" fill="#7a5233" opacity="0.6" />
        <path d="M-16 3 L2 4 L17 1 L15 -1 L1 1.6 L-14 1 Z" fill="#8a5a32" stroke="#2a1a0e" strokeWidth="0.6" />
        <path d="M-14 6.4 Q-2 9.4 15 4.4" fill="none" stroke="#c9a253" strokeWidth="0.9" />
        {/* Masts */}
        <line x1="-3" y1="2" x2="-3" y2="-23" stroke="#3b2414" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="8" y1="1.5" x2="8" y2="-15" stroke="#3b2414" strokeWidth="1.4" strokeLinecap="round" />
        {/* Billowing crimson sails: lit left half, shaded right half */}
        <path d="M-12 -20 Q-3 -23 6 -20 Q8 -12 6 -4 Q-3 -6 -12 -4 Q-14 -12 -12 -20 Z" fill={sail} stroke="#2a0a0e" strokeWidth="0.8" />
        <path d="M-12 -20 Q-9 -12 -12 -4 Q-14 -12 -12 -20 Z" fill="#fff" opacity="0.18" />
        <path d="M3 -13 Q8 -15 13 -13 Q14 -8 13 -3 Q8 -4 3 -3 Q2 -8 3 -13 Z" fill={sail} stroke="#2a0a0e" strokeWidth="0.7" />
        {/* Skull emblem */}
        <circle cx="-3" cy="-13" r="2.6" fill="#f2e8d2" />
        <circle cx="-3.9" cy="-13.4" r="0.6" fill="#2a0a0e" />
        <circle cx="-2.1" cy="-13.4" r="0.6" fill="#2a0a0e" />
        <path d="M-4.6 -9.6 L-1.4 -11.4 M-4.6 -11.4 L-1.4 -9.6" stroke="#f2e8d2" strokeWidth="0.8" />
        <path d="M-3 -23 L4 -21.6 L-3 -20 Z" fill="#111" />
        <path d="M-12 -20 Q-3 -23 6 -20" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.8" />
      </g>
    </g>
  );
});
