import parchmentGrain from '../assets/parchment-grain.svg';
import { useId } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import type { CaptainId } from '../core/captains.ts';
import type { ResourceType } from '../core/types.ts';
import { CaptainEmblem } from './CaptainEmblem.tsx';
import { ResourceIcon } from './ResourceIcon.tsx';
import { RESOURCE_META } from './resourceMeta.ts';
import { getCaptainDef } from '../i18n/game.ts';
import { getT, useT, withoutArticle } from '../i18n/index.ts';

export type CostCardType = 'route' | 'port' | 'citadel' | 'maneuver';
export type ManeuverKind = 'corsair' | 'tradewind' | 'chart' | 'monopoly' | 'expedition' | 'springtide' | 'vein';

export type GameCardProps =
  | {
      readonly variant: 'resource';
      readonly resource: ResourceType;
      readonly count?: number;
      readonly size?: 'fan' | 'sm' | 'md' | 'lg';
      readonly isActive?: boolean;
      readonly className?: string;
      readonly style?: CSSProperties;
      readonly onClick?: () => void;
    }
  | {
      readonly variant: 'cost';
      readonly costType: CostCardType;
      readonly size?: 'fan' | 'sm' | 'md' | 'lg';
      readonly isActive?: boolean;
      readonly className?: string;
      readonly style?: CSSProperties;
      readonly onClick?: () => void;
    }
  | {
      readonly variant: 'maneuver';
      readonly maneuverKind?: ManeuverKind;
      readonly flipped?: boolean;
      readonly size?: 'fan' | 'sm' | 'md' | 'lg';
      readonly className?: string;
      readonly style?: CSSProperties;
      readonly onClick?: () => void;
    }
  | {
      readonly variant: 'captain';
      readonly captainId: CaptainId;
      /** 'sm' shows name and emblem only; 'xl' adds the title and the full ability. */
      readonly size?: 'sm' | 'xl';
      readonly isActive?: boolean;
      /** Requirement still to be met; the card then only explains itself. */
      readonly lockedHint?: string;
      readonly className?: string;
      readonly style?: CSSProperties;
      readonly onClick?: () => void;
    };

type CaptainCardProps = Extract<GameCardProps, { readonly variant: 'captain' }>;

interface CostCardInfo {
  readonly title: string;
  readonly subtitle: string;
  readonly accent: string;
  readonly bgTop: string;
  readonly bgBottom: string;
  readonly cost: readonly { readonly resource: ResourceType; readonly amount: number }[];
}

const COST_CARD_INFO: Readonly<Record<CostCardType, CostCardInfo>> = {
  route: {
    get title() { return getT().gameCard.route; },
    get subtitle() { return getT().gameCard.routeSub; },
    accent: '#38bdf8',
    bgTop: '#0f3b5c',
    bgBottom: '#082036',
    cost: [
      { resource: 'wood', amount: 1 },
      { resource: 'brick', amount: 1 },
    ],
  },
  port: {
    get title() { return getT().gameCard.port; },
    get subtitle() { return getT().gameCard.portSub; },
    accent: '#fbbf24',
    bgTop: '#145348',
    bgBottom: '#0a2e28',
    cost: [
      { resource: 'wood', amount: 1 },
      { resource: 'brick', amount: 1 },
      { resource: 'sheep', amount: 1 },
      { resource: 'wheat', amount: 1 },
    ],
  },
  citadel: {
    get title() { return getT().gameCard.citadel; },
    get subtitle() { return getT().gameCard.citadelSub; },
    accent: '#c4b5fd',
    bgTop: '#3b245e',
    bgBottom: '#1c1233',
    cost: [
      { resource: 'wheat', amount: 2 },
      { resource: 'ore', amount: 3 },
    ],
  },
  maneuver: {
    get title() { return getT().gameCard.maneuver; },
    get subtitle() { return getT().gameCard.maneuverSub; },
    accent: '#fda4af',
    bgTop: '#581c38',
    bgBottom: '#2d0c1c',
    cost: [
      { resource: 'sheep', amount: 1 },
      { resource: 'wheat', amount: 1 },
      { resource: 'ore', amount: 1 },
    ],
  },
};

const MANEUVER_INFO: Readonly<
  Record<
    ManeuverKind,
    {
      readonly title: string;
      readonly tag: string;
      readonly effectLines: readonly [string, string];
      readonly bgTop: string;
      readonly bgBottom: string;
    }
  >
> = {
  corsair: {
    get title() { return getT().gameCard.corsair; },
    get tag() { return getT().gameCard.corsairTag; },
    get effectLines() { return getT().maneuverEffects.corsair; },
    bgTop: '#4c1d24',
    bgBottom: '#1f0b10',
  },
  tradewind: {
    get title() { return getT().gameCard.tradewind; },
    get tag() { return getT().gameCard.tradewindTag; },
    get effectLines() { return getT().maneuverEffects.tradewind; },
    bgTop: '#0f4c5c',
    bgBottom: '#07222b',
  },
  chart: {
    get title() { return getT().gameCard.chart; },
    get tag() { return getT().gameCard.tradeTag; },
    get effectLines() { return getT().maneuverEffects.chart; },
    bgTop: '#164e3f',
    bgBottom: '#09241d',
  },
  monopoly: {
    get title() { return getT().gameCard.monopoly; },
    get tag() { return getT().gameCard.tradeTag; },
    get effectLines() { return getT().maneuverEffects.monopoly; },
    bgTop: '#5a3d12',
    bgBottom: '#2a1b07',
  },
  expedition: {
    get title() { return getT().gameCard.expedition; },
    get tag() { return getT().gameCard.expeditionTag; },
    get effectLines() { return getT().maneuverEffects.expedition; },
    bgTop: '#4c3219',
    bgBottom: '#231509',
  },
  springtide: {
    get title() { return getT().gameCard.springtide; },
    get tag() { return getT().gameCard.springtideTag; },
    get effectLines() { return getT().maneuverEffects.springtide; },
    bgTop: '#1e3a8a',
    bgBottom: '#0b1536',
  },
  vein: {
    get title() { return getT().gameCard.vein; },
    get tag() { return getT().gameCard.veinTag; },
    get effectLines() { return getT().maneuverEffects.vein; },
    bgTop: '#3b1f4f',
    bgBottom: '#150a1f',
  },
};

function CardFrameSvg({
  uid,
  children,
}: {
  readonly uid: string;
  readonly children: React.ReactNode;
}) {
  return (
    <svg viewBox="0 0 150 210" className="game-card-svg" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-parchment`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#efe3c9" />
          <stop offset="52%" stopColor="#e2d3b5" />
          <stop offset="100%" stopColor="#cdb688" />
        </linearGradient>

        {/* Linen woven cardboard texture */}
        <pattern
          id={`${uid}-grain`}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 3 H6 M3 0 V6"
            stroke="#fffdf8"
            strokeWidth="0.45"
            opacity="0.32"
          />
          <path
            d="M0 0 L6 6 M6 0 L0 6"
            stroke="#785319"
            strokeWidth="0.35"
            opacity="0.1"
          />
        </pattern>

        <linearGradient id={`${uid}-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fae08c" />
          <stop offset="45%" stopColor="#c48f2e" />
          <stop offset="100%" stopColor="#7a5110" />
        </linearGradient>
      </defs>

      {/* Beveled card base */}
      <rect x="0" y="0" width="150" height="210" rx="12" fill={`url(#${uid}-parchment)`} />
      <rect x="0" y="0" width="150" height="210" rx="12" fill={`url(#${uid}-grain)`} />
      {/* feTurbulence paper, loaded as an image: the browser runs the filter once for every card */}
      <image href={parchmentGrain} width="150" height="210" preserveAspectRatio="xMidYMid slice" />

      {/* Top-left bright bevel & bottom-right shadow bevel */}
      <path
        d="M 12 1.2 L 138 1.2 Q 148.8 1.2 148.8 12 L 148.8 190"
        fill="none"
        stroke="rgba(255, 246, 222, 0.6)"
        strokeWidth="1.6"
      />
      <path
        d="M 148.8 20 L 148.8 198 Q 148.8 208.8 138 208.8 L 12 208.8 Q 1.2 208.8 1.2 198"
        fill="none"
        stroke="rgba(96, 63, 16, 0.45)"
        strokeWidth="1.6"
      />

      {/* Double aged-gold filigree frame */}
      <rect
        x="4.5"
        y="4.5"
        width="141"
        height="201"
        rx="9"
        fill="none"
        stroke={`url(#${uid}-gold)`}
        strokeWidth="1.7"
      />
      <rect
        x="8.2"
        y="8.2"
        width="133.6"
        height="193.6"
        rx="6.2"
        fill="none"
        stroke="#9f7120"
        strokeWidth="0.9"
        opacity="0.88"
      />

      {/* Ornate antique gold corner flourishes */}
      <g fill="#b58124" stroke="#f7dc84" strokeWidth="0.55">
        <path d="M8,16 Q8,8 16,8 L10,8 L8,10 Z" />
        <circle cx="10.5" cy="10.5" r="1.7" />
        <path d="M142,16 Q142,8 134,8 L140,8 L142,10 Z" />
        <circle cx="139.5" cy="10.5" r="1.7" />
        <path d="M8,194 Q8,202 16,202 L10,202 L8,200 Z" />
        <circle cx="10.5" cy="199.5" r="1.7" />
        <path d="M142,194 Q142,202 134,202 L140,202 L142,200 Z" />
        <circle cx="139.5" cy="199.5" r="1.7" />
      </g>

      {children}
    </svg>
  );
}

function ResourceArt({
  resource,
  uid,
}: {
  readonly resource: ResourceType;
  readonly uid: string;
}) {
  return (
    <g>
      <defs>
        <clipPath id={`${uid}-art-clip`}>
          <rect x="13" y="34" width="124" height="122" rx="6" />
        </clipPath>
        <linearGradient id={`${uid}-sky`} x1="0%" y1="0%" x2="0%" y2="100%">
          {resource === 'wood' && (
            <>
              <stop offset="0%" stopColor="#0d5c46" />
              <stop offset="100%" stopColor="#03261d" />
            </>
          )}
          {resource === 'brick' && (
            <>
              <stop offset="0%" stopColor="#9a3412" />
              <stop offset="100%" stopColor="#431407" />
            </>
          )}
          {resource === 'sheep' && (
            <>
              <stop offset="0%" stopColor="#4d7c0f" />
              <stop offset="100%" stopColor="#1a2e05" />
            </>
          )}
          {resource === 'wheat' && (
            <>
              <stop offset="0%" stopColor="#d97706" />
              <stop offset="100%" stopColor="#451a03" />
            </>
          )}
          {resource === 'ore' && (
            <>
              <stop offset="0%" stopColor="#312e81" />
              <stop offset="100%" stopColor="#0f172a" />
            </>
          )}
        </linearGradient>
      </defs>

      <rect
        x="13"
        y="34"
        width="124"
        height="122"
        rx="6"
        fill={`url(#${uid}-sky)`}
        stroke="#b6862c"
        strokeWidth="1.2"
      />

      <g clipPath={`url(#${uid}-art-clip)`}>
        {resource === 'wood' && (
          <g>
            {/* Atmospheric canopy depth & golden sunbeams */}
            <path d="M13,94 Q48,74 86,92 T137,86 L137,156 L13,156 Z" fill="#022c22" opacity="0.65" />
            <polygon points="68,34 38,156 76,156" fill="#6ee7b7" opacity="0.14" />
            <polygon points="94,34 78,156 126,156" fill="#a7f3d0" opacity="0.1" />
            <path d="M13,128 Q45,98 78,124 T137,118 L137,156 L13,156 Z" fill="#064e3b" />
            {/* Teak tree trunks & illuminated crowns */}
            <rect x="33" y="88" width="9" height="68" fill="#5c3a21" />
            <rect x="69" y="72" width="12" height="84" fill="#4a2e19" />
            <rect x="73" y="72" width="4" height="84" fill="#7c4d2b" opacity="0.7" />
            <rect x="108" y="92" width="8" height="64" fill="#5c3a21" />
            <circle cx="38" cy="82" r="24" fill="#059669" />
            <circle cx="112" cy="86" r="21" fill="#047857" />
            <circle cx="75" cy="66" r="30" fill="#10b981" />
            <circle cx="62" cy="56" r="18" fill="#6ee7b7" opacity="0.45" />
            <path d="M18,156 Q34,132 52,156" fill="#10b981" opacity="0.85" />
            <path d="M92,156 Q114,130 132,156" fill="#059669" />
          </g>
        )}

        {resource === 'brick' && (
          <g>
            {/* Glowing volcanic horizon & distant ridge */}
            <circle cx="75" cy="66" r="32" fill="#fb923c" opacity="0.26" />
            <polygon points="13,98 44,68 78,84 112,62 137,82 137,156 13,156" fill="#5b1e0c" opacity="0.75" />
            <polygon points="13,115 48,86 92,94 137,78 137,156 13,156" fill="#7c2d12" />
            <polygon points="13,134 62,110 108,120 137,104 137,156 13,156" fill="#9a3412" />
            <path
              d="M52,108 L68,124 L62,140 L76,154"
              fill="none"
              stroke="#fb7185"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <g stroke="#431407" strokeWidth="1.2">
              <rect x="24" y="122" width="32" height="15" rx="2" fill="#ea580c" />
              <rect x="59" y="122" width="34" height="15" rx="2" fill="#c2410c" />
              <rect x="38" y="105" width="34" height="15" rx="2" fill="#f97316" />
              <rect x="76" y="108" width="32" height="14" rx="2" fill="#ea580c" />
              <rect x="40" y="139" width="36" height="15" rx="2" fill="#fb923c" />
              <line x1="40" y1="107" x2="70" y2="107" stroke="#fed7aa" strokeWidth="1" opacity="0.75" />
            </g>
          </g>
        )}

        {resource === 'sheep' && (
          <g>
            <circle cx="110" cy="58" r="16" fill="#fef08a" opacity="0.82" />
            <path d="M13,94 Q60,76 137,92 L137,156 L13,156 Z" fill="#3f6212" opacity="0.65" />
            <path d="M13,108 Q50,86 92,106 T137,98 L137,156 L13,156 Z" fill="#65a30d" />
            <path d="M13,128 Q64,110 137,130 L137,156 L13,156 Z" fill="#84cc16" />
            {[42, 75, 108].map((x, idx) => (
              <g key={x} transform={`translate(${x}, ${idx === 1 ? 104 : 114})`}>
                <line
                  x1="0"
                  y1="44"
                  x2="0"
                  y2="-24"
                  stroke="#365314"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <ellipse cx="0" cy="-28" rx="3.4" ry="11" fill="#ecfccb" />
                <ellipse
                  cx="-9"
                  cy="-18"
                  rx="3"
                  ry="9.5"
                  fill="#bef264"
                  transform="rotate(-48 -9 -18)"
                />
                <ellipse
                  cx="9"
                  cy="-18"
                  rx="3"
                  ry="9.5"
                  fill="#bef264"
                  transform="rotate(48 9 -18)"
                />
                <ellipse
                  cx="-11"
                  cy="-6"
                  rx="2.6"
                  ry="8"
                  fill="#a3e635"
                  transform="rotate(-74 -11 -6)"
                />
                <ellipse
                  cx="11"
                  cy="-6"
                  rx="2.6"
                  ry="8"
                  fill="#a3e635"
                  transform="rotate(74 11 -6)"
                />
              </g>
            ))}
          </g>
        )}

        {resource === 'wheat' && (
          <g>
            <circle cx="75" cy="70" r="28" fill="#fef08a" opacity="0.55" />
            <path d="M13,98 Q75,78 137,98 L137,156 L13,156 Z" fill="#92400e" opacity="0.6" />
            <path d="M13,112 Q75,92 137,114 L137,156 L13,156 Z" fill="#b45309" />
            <path d="M13,128 Q75,112 137,128 L137,156 L13,156 Z" fill="#d97706" />
            {[36, 75, 114].map((x, idx) => (
              <g key={x} transform={`translate(${x}, ${idx === 1 ? 94 : 106}) scale(${idx === 1 ? 1.15 : 0.9})`}>
                <line x1="0" y1="48" x2="0" y2="0" stroke="#78350f" strokeWidth="2.4" />
                <circle cx="0" cy="0" r="5" fill="#fffbeb" />
                {[0, 60, 120, 180, 240, 300].map((deg) => (
                  <ellipse
                    key={deg}
                    cx="0"
                    cy="-11"
                    rx="3.8"
                    ry="7"
                    fill="#fbbf24"
                    stroke="#92400e"
                    strokeWidth="0.9"
                    transform={`rotate(${deg})`}
                  />
                ))}
              </g>
            ))}
          </g>
        )}

        {resource === 'ore' && (
          <g>
            <ellipse cx="75" cy="58" rx="28" ry="10" fill="#fb7185" opacity="0.4" />
            <polygon points="13,130 40,86 64,104 94,76 137,118 137,156 13,156" fill="#1e293b" opacity="0.8" />
            <polygon points="13,156 54,68 75,78 96,68 137,156" fill="#334155" />
            <polygon points="62,72 75,78 88,72 79,66 71,66" fill="#f97316" opacity="0.9" />
            <polygon
              points="46,154 34,110 54,84 68,112 64,154"
              fill="#6d28d9"
              stroke="#ddd6fe"
              strokeWidth="1.2"
            />
            <polygon points="54,84 50,118 64,154 68,112" fill="#4c1d95" />
            <polygon
              points="74,154 66,102 82,74 100,104 92,154"
              fill="#7c3aed"
              stroke="#ede9fe"
              strokeWidth="1.3"
            />
            <polygon points="82,74 79,116 92,154 100,104" fill="#3b0764" />
            <polygon points="82,74 90,94 74,98" fill="#f5f3ff" opacity="0.72" />
          </g>
        )}
      </g>
    </g>
  );
}

function CostArt({
  costType,
  uid,
}: {
  readonly costType: CostCardType;
  readonly uid: string;
}) {
  const info = COST_CARD_INFO[costType];
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-cost-bg`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={info.bgTop} />
          <stop offset="100%" stopColor={info.bgBottom} />
        </linearGradient>
      </defs>

      <rect
        x="13"
        y="34"
        width="124"
        height="102"
        rx="6"
        fill={`url(#${uid}-cost-bg)`}
        stroke="#b6862c"
        strokeWidth="1.2"
      />

      {costType === 'route' && (
        <g transform="translate(75, 85)">
          <path d="M-54,28 Q-24,18 0,28 T54,24" fill="none" stroke="#38bdf8" strokeWidth="2.4" opacity="0.5" />
          <path d="M-46,37 Q-18,28 8,37 T48,34" fill="none" stroke="#7dd3fc" strokeWidth="1.8" opacity="0.4" />
          <path d="M-38,14 Q-4,-12 38,-18" fill="none" stroke="#fde047" strokeWidth="3" strokeDasharray="6 5" strokeLinecap="round" />
          {/* Compass rose */}
          <circle cx="0" cy="-6" r="18" fill="none" stroke="#f3d478" strokeWidth="1.2" opacity="0.6" />
          <polygon points="0,-28 4,-10 0,-6 -4,-10" fill="#fbbf24" />
          <polygon points="0,16 4,-2 0,-6 -4,-2" fill="#cbd5e1" />
          <polygon points="-22,-6 -4,-10 0,-6 -4,-2" fill="#cbd5e1" />
          <polygon points="22,-6 4,-10 0,-6 4,-2" fill="#fbbf24" />
        </g>
      )}

      {costType === 'port' && (
        <g transform="translate(75, 92)">
          <rect x="-56" y="14" width="112" height="24" fill="#0e7490" opacity="0.45" />
          {/* Pier & lighthouse */}
          <rect x="-46" y="12" width="92" height="6" rx="2" fill="#b45309" />
          <rect x="-38" y="18" width="5" height="14" fill="#78350f" />
          <rect x="-12" y="18" width="5" height="14" fill="#78350f" />
          <rect x="14" y="18" width="5" height="14" fill="#78350f" />
          <rect x="34" y="18" width="5" height="14" fill="#78350f" />
          {/* Harbor house */}
          <polygon points="-32,12 -32,-8 -16,-20 0,-8 0,12" fill="#f59e0b" stroke="#fef3c7" strokeWidth="1.4" />
          {/* Sailboat */}
          <polygon points="10,-2 28,-30 28,-2" fill="#f8fafc" />
          <polygon points="30,-2 42,-20 30,-2" fill="#fde68a" />
          <polygon points="6,2 44,2 38,11 12,11" fill="#9a3412" />
        </g>
      )}

      {costType === 'citadel' && (
        <g transform="translate(75, 96)">
          <polygon points="-46,24 -46,-16 -34,-28 -22,-16 -22,-6 22,-6 22,-20 34,-32 46,-20 46,24" fill="#6d28d9" stroke="#e9d5ff" strokeWidth="1.5" />
          <rect x="-24" y="-14" width="48" height="38" fill="#4c1d95" stroke="#ddd6fe" strokeWidth="1.2" />
          {/* Gate & banners */}
          <path d="M-10,24 L-10,8 A10,10 0 0 1 10,8 L10,24 Z" fill="#0f172a" stroke="#fbbf24" strokeWidth="1.4" />
          <polygon points="-34,-28 -34,-40 -22,-34" fill="#fbbf24" />
          <polygon points="34,-32 34,-44 46,-38" fill="#fbbf24" />
          <circle cx="0" cy="-22" r="4.5" fill="#fde047" />
        </g>
      )}

      {costType === 'maneuver' && (
        <g transform="translate(75, 86)">
          {/* Nautical scroll & astrolabe */}
          <rect x="-36" y="-26" width="72" height="54" rx="5" fill="#f6e7c8" stroke="#b6862c" strokeWidth="1.5" />
          <line x1="-24" y1="-12" x2="24" y2="-12" stroke="#92400e" strokeWidth="1.8" opacity="0.6" />
          <line x1="-24" y1="0" x2="18" y2="0" stroke="#92400e" strokeWidth="1.8" opacity="0.6" />
          <line x1="-24" y1="12" x2="8" y2="12" stroke="#92400e" strokeWidth="1.8" opacity="0.6" />
          <circle cx="20" cy="14" r="12" fill="#be123c" stroke="#fda4af" strokeWidth="1.5" />
          <polygon points="20,7 22,12 27,14 22,16 20,21 18,16 13,14 18,12" fill="#fde68a" />
        </g>
      )}
    </g>
  );
}

function ManeuverBackArt({ uid }: { readonly uid: string }) {
  const t = useT();
  return (
    <CardFrameSvg uid={uid}>
      <defs>
        <linearGradient id={`${uid}-back-sea`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#132a4f" />
          <stop offset="50%" stopColor="#0a1931" />
          <stop offset="100%" stopColor="#1e1b4b" />
        </linearGradient>
      </defs>

      <rect
        x="12"
        y="12"
        width="126"
        height="186"
        rx="6"
        fill={`url(#${uid}-back-sea)`}
        stroke="#d4a644"
        strokeWidth="1.3"
      />
      <rect
        x="17"
        y="17"
        width="116"
        height="176"
        rx="4"
        fill="none"
        stroke="#d4a644"
        strokeWidth="0.7"
        strokeDasharray="4 3"
        opacity="0.7"
      />

      {/* Compass medallion */}
      <g transform="translate(75, 98)">
        <circle cx="0" cy="0" r="38" fill="rgba(212, 166, 68, 0.08)" stroke="#d4a644" strokeWidth="1.3" />
        <circle cx="0" cy="0" r="28" fill="none" stroke="#f3d478" strokeWidth="0.8" opacity="0.6" />
        <polygon points="0,-42 7,-9 0,0 -7,-9" fill="#f3d478" />
        <polygon points="0,42 7,9 0,0 -7,9" fill="#94a3b8" />
        <polygon points="-42,0 -9,-7 0,0 -9,7" fill="#94a3b8" />
        <polygon points="42,0 9,-7 0,0 9,7" fill="#f3d478" />
        <polygon points="-24,-24 -4,-10 0,0 -10,-4" fill="#c59333" />
        <polygon points="24,-24 10,-4 0,0 4,-10" fill="#c59333" />
        <polygon points="-24,24 -10,4 0,0 -4,10" fill="#c59333" />
        <polygon points="24,24 4,10 0,0 10,4" fill="#c59333" />
        <circle cx="0" cy="0" r="7" fill="#0f172a" stroke="#f3d478" strokeWidth="1.6" />
      </g>

      <text
        x="75"
        y="166"
        textAnchor="middle"
        fill="#f3d478"
        fontSize="10"
        fontWeight="800"
        letterSpacing="2.4"
      >
        {t.gameCard.maneuver.toUpperCase()}
      </text>
    </CardFrameSvg>
  );
}

function ManeuverFrontArt({
  kind,
  uid,
}: {
  readonly kind: ManeuverKind;
  readonly uid: string;
}) {
  const info = MANEUVER_INFO[kind];

  return (
    <CardFrameSvg uid={uid}>
      <defs>
        <linearGradient id={`${uid}-m-bg`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={info.bgTop} />
          <stop offset="100%" stopColor={info.bgBottom} />
        </linearGradient>
      </defs>

      <text
        x="75"
        y="25"
        textAnchor="middle"
        fill="#3b260b"
        fontSize={info.title.length > 16 ? 9.5 : 11}
        fontWeight="800"
        {...(info.title.length > 19 ? { textLength: 128, lengthAdjust: 'spacingAndGlyphs' } : {})}
      >
        {info.title}
      </text>

      <rect
        x="13"
        y="34"
        width="124"
        height="104"
        rx="6"
        fill={`url(#${uid}-m-bg)`}
        stroke="#b6862c"
        strokeWidth="1.2"
      />

      <g transform="translate(75, 86)">
        {kind === 'corsair' && (
          <g>
            <path d="M-38,24 Q0,14 38,24" fill="none" stroke="#fda4af" strokeWidth="2" opacity="0.55" />
            <polygon points="-26,10 26,10 18,22 -18,22" fill="#18181b" stroke="#fda4af" strokeWidth="1.3" />
            <polygon points="-4,6 -4,-30 22,-8" fill="#be123c" stroke="#fecdd3" strokeWidth="1.1" />
            <polygon points="-8,6 -8,-22 -24,-6" fill="#9f1239" />
            <circle cx="8" cy="-12" r="3.5" fill="#fde68a" />
          </g>
        )}
        {kind === 'tradewind' && (
          <g>
            <path d="M-40,-10 Q-10,-26 18,-10 T42,-14" fill="none" stroke="#67e8f9" strokeWidth="3" strokeLinecap="round" />
            <path d="M-36,6 Q-6,-8 22,6 T40,2" fill="none" stroke="#bae6fd" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M-28,22 Q2,10 32,20" fill="none" stroke="#fde047" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        )}
        {kind === 'chart' && (
          <g>
            <rect x="-32" y="-22" width="64" height="44" rx="4" fill="#f5e6c8" stroke="#d4a644" strokeWidth="1.4" />
            <circle cx="-10" cy="-2" r="10" fill="#10b981" opacity="0.55" />
            <circle cx="14" cy="6" r="7" fill="#f59e0b" opacity="0.6" />
            <path d="M-10,-2 L14,6" stroke="#b91c1c" strokeWidth="2" strokeDasharray="3 2" />
          </g>
        )}
        {kind === 'monopoly' && (
          <g>
            <path d="M-40,-26 -20,-12 M40,-26 20,-12 M0,-38 0,-20" fill="none" stroke="#f6dfa0" strokeWidth="2.4" strokeDasharray="4 3" strokeLinecap="round" />
            <path d="M-26,-2 Q-26,-14 0,-14 Q26,-14 26,-2 Z" fill="#8a5a24" stroke="#f6dfa0" strokeWidth="1.4" />
            <rect x="-26" y="-2" width="52" height="28" rx="2" fill="#6e4318" stroke="#f6dfa0" strokeWidth="1.4" />
            <path d="M-14,-13 V26 M14,-13 V26" stroke="#d4a644" strokeWidth="3" />
            <circle cy="5" r="6" fill="#fbbf24" stroke="#fef3c7" strokeWidth="1.2" />
          </g>
        )}
        {kind === 'expedition' && (
          <g>
            <polygon points="0,-32 9,-10 32,-10 14,4 20,26 0,13 -20,26 -14,4 -32,-10 -9,-10" fill="#fbbf24" stroke="#fef3c7" strokeWidth="1.4" />
          </g>
        )}
        {kind === 'springtide' && (
          <g>
            {/* Full moon over a rising swell, and the tide tokens it brings ashore */}
            <circle cx="20" cy="-22" r="10" fill="#e0e7ff" stroke="#c7d2fe" strokeWidth="1" />
            <circle cx="24" cy="-25" r="2.2" fill="#c7d2fe" />
            <path d="M-44,2 Q-30,-14 -16,2 T12,2 T40,2 V26 H-44 Z" fill="#2563eb" opacity="0.85" />
            <path d="M-44,10 Q-30,-4 -16,10 T12,10 T40,10" fill="none" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />
            <path d="M-44,18 Q-30,6 -16,18 T12,18 T40,18" fill="none" stroke="#bfdbfe" strokeWidth="1.4" strokeLinecap="round" opacity="0.8" />
            {[-26, -12, 2].map((x, i) => (
              <g key={x} transform={`translate(${x}, ${-18 + i * 4})`}>
                <circle r="6" fill="#0e7490" stroke="#a5f3fc" strokeWidth="1.3" />
                <path d="M-3,0 Q0,-3 3,0" fill="none" stroke="#a5f3fc" strokeWidth="1.2" />
              </g>
            ))}
          </g>
        )}
        {kind === 'vein' && (
          <g>
            {/* A volcano split open by a seam of obsidian */}
            <path d="M-40,26 L-12,-16 H12 L40,26 Z" fill="#44403c" stroke="#a8a29e" strokeWidth="1.2" />
            <path d="M-12,-16 Q0,-10 12,-16 L8,-22 H-8 Z" fill="#f97316" opacity="0.9" />
            <path d="M-6,-24 Q-10,-32 -4,-36 M4,-24 Q8,-30 4,-36" fill="none" stroke="#fdba74" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
            <path d="M-2,-14 L-8,0 L2,6 L-4,24" fill="none" stroke="#c084fc" strokeWidth="2.6" strokeLinejoin="round" />
            <polygon points="10,4 18,-4 24,8 16,16" fill="#581c87" stroke="#e9d5ff" strokeWidth="1.2" />
            <polygon points="-22,12 -15,6 -10,16 -18,20" fill="#6b21a8" stroke="#e9d5ff" strokeWidth="1" />
          </g>
        )}
      </g>

      {(() => {
        const pill = Math.max(58, info.tag.length * 6.4 + 14);
        return <rect x={75 - pill / 2} y="144" width={pill} height="15" rx="7.5" fill="#291a08" />;
      })()}
      <text
        x="75"
        y="154.5"
        textAnchor="middle"
        fill="#fde68a"
        fontSize="8"
        fontWeight="800"
        letterSpacing="0.8"
      >
        {info.tag.toUpperCase()}
      </text>

      <text
        x="75"
        y="174"
        textAnchor="middle"
        fill="#3b260b"
        fontSize="8.4"
        fontWeight="600"
      >
        <tspan x="75" dy="0">
          {info.effectLines[0]}
        </tspan>
        <tspan x="75" dy="11">
          {info.effectLines[1]}
        </tspan>
      </text>
    </CardFrameSvg>
  );
}

/** Printing ink of each captain card: the accent colour, dark enough for parchment. */
const CAPTAIN_INK: Readonly<Record<CaptainId, string>> = {
  cartographer: '#17495f',
  merchant: '#6d4a12',
  forger: '#41306b',
  lookout: '#7c1f30',
  shipowner: '#0f4f4a',
  astronomer: '#2a3568',
};

const CARD_SERIF = "'Cormorant Garamond', Georgia, serif";

/** Greedy word wrap for SVG text, which has no line breaking of its own. */
function wrapWords(text: string, maxChars: number): readonly string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + word.length + 1 <= maxChars) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

function tiltCard(event: PointerEvent<HTMLElement>) {
  const card = event.currentTarget;
  const rect = card.getBoundingClientRect();
  const px = (event.clientX - rect.left) / rect.width - 0.5;
  const py = (event.clientY - rect.top) / rect.height - 0.5;
  card.style.setProperty('--tilt-x', `${(-py * 22).toFixed(2)}deg`);
  card.style.setProperty('--tilt-y', `${(px * 26).toFixed(2)}deg`);
}

function resetTilt(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.removeProperty('--tilt-x');
  event.currentTarget.style.removeProperty('--tilt-y');
}

function CaptainCard(props: CaptainCardProps) {
  const uid = useId();
  const captain = getCaptainDef(props.captainId);
  const ink = CAPTAIN_INK[props.captainId];
  const size = props.size ?? 'sm';
  const isFull = size === 'xl';
  const medallion = isFull ? { y: 84, r: 38 } : { y: 118, r: 50 };
  const panel = isFull ? { y: 36, h: 96 } : { y: 42, h: 152 };

  const art = (
    <CardFrameSvg uid={uid}>
      {/* Engraved plate border: double rule, dotted line and corner studs */}
      <rect x="6.5" y="6.5" width="137" height="197" rx="8" fill="none" stroke={ink} strokeWidth="1.6" />
      <rect x="10" y="10" width="130" height="190" rx="6" fill="none" stroke={ink} strokeWidth="0.7" strokeDasharray="1.4 2.2" />
      {[
        [10, 10],
        [140, 10],
        [10, 200],
        [140, 200],
      ].map(([cx, cy]) => (
        <g key={`${cx}-${cy}`} transform={`translate(${cx} ${cy}) rotate(45)`}>
          <rect x="-4.5" y="-4.5" width="9" height="9" fill="#e2d3b5" stroke={ink} strokeWidth="1.2" />
          <rect x="-1.8" y="-1.8" width="3.6" height="3.6" fill={ink} />
        </g>
      ))}

      <text
        x="75"
        y={isFull ? 29 : 34}
        textAnchor="middle"
        fill="#2d1e09"
        fontFamily={CARD_SERIF}
        fontSize={isFull ? 17 : 23}
        fontWeight="700"
      >
        {isFull ? captain.name : withoutArticle(captain.name)}
      </text>

      {/* Burin rays behind the medallion */}
      <clipPath id={`${uid}-plate`}>
        <rect x="15" y={panel.y} width="120" height={panel.h} rx="3" />
      </clipPath>
      <g clipPath={`url(#${uid}-plate)`}>
        <g stroke={ink} strokeWidth="0.55" opacity="0.5">
          {Array.from({ length: 60 }, (_, i) => {
            const angle = (i * Math.PI) / 30;
            return (
              <line
                key={i}
                x1={75 + Math.cos(angle) * (medallion.r + 5)}
                y1={medallion.y + Math.sin(angle) * (medallion.r + 5)}
                x2={75 + Math.cos(angle) * 130}
                y2={medallion.y + Math.sin(angle) * 130}
              />
            );
          })}
        </g>
      </g>
      <rect x="15" y={panel.y} width="120" height={panel.h} rx="3" fill="none" stroke={ink} strokeWidth="1" />

      <g transform={`translate(75 ${medallion.y})`}>
        <circle r={medallion.r + 4} fill={`url(#${uid}-gold)`} stroke="#4a3110" strokeWidth="0.8" />
        <circle r={medallion.r} fill={ink} stroke="#2a1a08" strokeWidth="1" />
        <circle r={medallion.r - 3} fill="none" stroke="#f3e6c4" strokeWidth="0.7" strokeDasharray="0.8 2.6" opacity="0.8" />
        <g transform={`translate(${-medallion.r * 0.72} ${-medallion.r * 0.72})`} color="#f6e9c8">
          <CaptainEmblem captainId={props.captainId} size={medallion.r * 1.44} />
        </g>
      </g>

      {isFull && (
        <>
          <path d="M22 138 H128 L122 145.5 L128 153 H22 L28 145.5 Z" fill={ink} />
          <text x="75" y="149" textAnchor="middle" fill="#f6e9c8" fontFamily={CARD_SERIF} fontSize="10.5" fontWeight="700">
            {captain.title}
          </text>
          <text textAnchor="middle" fill="#2d1e09" fontSize="7.6" fontWeight="600">
            {wrapWords(captain.description, 29).map((line, i) => (
              <tspan key={line} x="75" y={164.5 + i * 9.6}>
                {line}
              </tspan>
            ))}
          </text>
        </>
      )}
    </CardFrameSvg>
  );

  const shared = {
    className: `game-card game-card-captain game-card-${size} ${
      props.isActive ? 'is-elevated' : ''
    } ${props.lockedHint ? 'is-locked' : ''} ${props.className ?? ''}`,
    style: props.style,
    onPointerMove: tiltCard,
    onPointerLeave: resetTilt,
    onPointerCancel: resetTilt,
    'aria-label': `${captain.name}, ${captain.title}. ${props.lockedHint ? `${props.lockedHint} ` : ''}${captain.description}`,
  };

  return props.onClick ? (
    <button type="button" {...shared} aria-pressed={props.isActive ?? false} onClick={props.onClick}>
      {art}
    </button>
  ) : (
    <div {...shared} role="img">
      {art}
    </div>
  );
}

export function GameCard(props: GameCardProps) {
  const t = useT();
  const uid = useId();

  if (props.variant === 'captain') {
    return <CaptainCard {...props} />;
  }

  const size = props.size ?? 'md';

  if (props.variant === 'maneuver') {
    const kind = props.maneuverKind ?? 'corsair';
    const flipped = props.flipped ?? false;

    return (
      <button
        type="button"
        className={`game-card game-card-${size} game-card-flip-shell ${
          props.className ?? ''
        }`}
        style={props.style}
        onClick={props.onClick}
        aria-pressed={flipped}
        aria-label={t.gameCard.maneuverCard(MANEUVER_INFO[kind].title, flipped ? t.gameCard.front : t.gameCard.back)}
      >
        <div className={`game-card-flipper ${flipped ? 'is-flipped' : ''}`}>
          <div className="game-card-face game-card-back">
            <ManeuverBackArt uid={`${uid}-back`} />
          </div>
          <div className="game-card-face game-card-front">
            <ManeuverFrontArt kind={kind} uid={`${uid}-front`} />
          </div>
        </div>
      </button>
    );
  }

  if (props.variant === 'resource') {
    const meta = RESOURCE_META[props.resource];
    const count = props.count ?? 0;

    return (
      <button
        type="button"
        className={`game-card game-card-${size} ${
          props.isActive ? 'is-elevated' : ''
        } ${count === 0 ? 'is-zero' : ''} ${props.className ?? ''}`}
        style={props.style}
        onClick={props.onClick}
        aria-label={`${meta.label} (${meta.terrainLabel}): ${count}`}
      >
        <CardFrameSvg uid={uid}>
          {/* Engraved frame tinted per resource, with corner ornaments */}
          <g aria-hidden="true">
            <rect x="6.5" y="6.5" width="137" height="197" rx="8" fill="none" stroke={meta.accentDark} strokeWidth="1.5" opacity="0.8" />
            <rect x="10" y="10" width="130" height="190" rx="6" fill="none" stroke={meta.accentDark} strokeWidth="0.6" strokeDasharray="1.4 2.2" opacity="0.55" />
            {[
              [6.5, 6.5],
              [143.5, 6.5],
              [6.5, 203.5],
              [143.5, 203.5],
            ].map(([cx, cy]) => (
              <g key={`${cx}-${cy}`} transform={`translate(${cx} ${cy}) rotate(45)`}>
                <rect x="-4" y="-4" width="8" height="8" fill="#e2d3b5" stroke={meta.accentDark} strokeWidth="1.2" />
                <rect x="-1.6" y="-1.6" width="3.2" height="3.2" fill={meta.accentDark} />
              </g>
            ))}
          </g>
          <text
            x="75"
            y="25"
            textAnchor="middle"
            fill="#2d1e09"
            fontSize="10.5"
            fontWeight="800"
            letterSpacing="0.4"
          >
            {meta.label.toUpperCase()}
          </text>

          <ResourceArt resource={props.resource} uid={uid} />

          <rect x="26" y="164" width="98" height="24" rx="12" fill={meta.accentDark} stroke="#b6862c" strokeWidth="1" />
          <text
            x="75"
            y="179.5"
            textAnchor="middle"
            fill="#fef3c7"
            fontSize="9.5"
            fontWeight="700"
            letterSpacing="0.8"
          >
            {meta.terrainLabel.toUpperCase()}
          </text>
        </CardFrameSvg>

        {props.count !== undefined && (
          <span className={`card-count-badge ${count === 0 ? 'is-empty' : ''}`}>
            {count}
          </span>
        )}
      </button>
    );
  }

  const info = COST_CARD_INFO[props.costType];
  return (
    <div
      className={`game-card game-card-${size} ${
        props.isActive ? 'is-elevated' : ''
      } ${props.className ?? ''}`}
      style={props.style}
      onClick={props.onClick}
      role={props.onClick ? 'button' : undefined}
      tabIndex={props.onClick ? 0 : undefined}
    >
      <CardFrameSvg uid={uid}>
        <text
          x="75"
          y="25"
          textAnchor="middle"
          fill="#2d1e09"
          fontSize="10.5"
          fontWeight="800"
        >
          {info.title.toUpperCase()}
        </text>

        <CostArt costType={props.costType} uid={uid} />

        <text
          x="75"
          y="151"
          textAnchor="middle"
          fill="#5c4018"
          fontSize="8.8"
          fontWeight="700"
        >
          {info.subtitle}
        </text>
      </CardFrameSvg>

      <div className="cost-card-strip" aria-label={t.gameCard.costOf(info.title)}>
        {info.cost.map(({ resource, amount }) => (
          <span key={resource} className="cost-card-pill">
            <ResourceIcon resource={resource} size={13} />
            <span>{amount}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
