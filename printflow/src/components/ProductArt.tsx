import { useId } from 'react';
import type { ArtKind } from '../types';
import { cls } from '../lib/format';

/**
 * Ilustrações vetoriais originais geradas em SVG — nenhuma imagem externa.
 * Em produção, as fotos dos produtos viriam do armazenamento de arquivos (CDN).
 */

const palettes = [
  ['#2563EB', '#7C3AED', '#D946EF', '#FACC15'],
  ['#D946EF', '#F97316', '#FACC15', '#2563EB'],
  ['#F97316', '#FACC15', '#2563EB', '#7C3AED'],
  ['#7C3AED', '#2563EB', '#22C55E', '#FACC15'],
];

function Blobs({ c }: { c: string[] }) {
  return (
    <>
      <circle cx="40" cy="40" r="60" fill={c[0]} opacity=".14" />
      <circle cx="210" cy="170" r="70" fill={c[2]} opacity=".14" />
      <circle cx="220" cy="30" r="18" fill={c[3]} opacity=".5" />
    </>
  );
}

function Graphic({ c, x, y, w, h, r = 8 }: { c: string[]; x: number; y: number; w: number; h: number; r?: number }) {
  const id = `g${useId().replace(/:/g, '')}`;
  return (
    <g>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c[0]} />
          <stop offset=".6" stopColor={c[1]} />
          <stop offset="1" stopColor={c[2]} />
        </linearGradient>
        <clipPath id={`${id}c`}>
          <rect x={x} y={y} width={w} height={h} rx={r} />
        </clipPath>
      </defs>
      <rect x={x} y={y} width={w} height={h} rx={r} fill={`url(#${id})`} />
      <g clipPath={`url(#${id}c)`}>
        <circle cx={x + w * 0.85} cy={y + h * 0.15} r={h * 0.45} fill={c[3]} opacity=".9" />
        <path d={`M${x} ${y + h * 0.75} Q ${x + w * 0.35} ${y + h * 0.45} ${x + w * 0.6} ${y + h * 0.8} T ${x + w} ${y + h * 0.7} V ${y + h} H ${x} Z`} fill="#fff" opacity=".25" />
      </g>
    </g>
  );
}

export function ProductArt({ kind, variant = 0, className, image }: { kind: ArtKind; variant?: number; className?: string; image?: string }) {
  if (image) return <img src={image} alt="" className={cls('h-full w-full object-cover', className)} />;
  const c = palettes[variant % palettes.length];
  return (
    <svg viewBox="0 0 260 200" className={cls('h-full w-full', className)} role="img" aria-label={`Ilustração: ${kind}`}>
      <rect width="260" height="200" fill="#F8FAFC" />
      <Blobs c={c} />
      {kind === 'card' && (
        <g>
          <g transform="rotate(-12 130 100)">
            <rect x="62" y="62" width="130" height="76" rx="8" fill="#fff" stroke="#E2E8F0" />
            <rect x="74" y="112" width="60" height="5" rx="2.5" fill="#CBD5E1" />
          </g>
          <g transform="rotate(6 130 100)">
            <Graphic c={c} x={70} y={58} w={130} h={76} />
            <rect x="84" y="108" width="54" height="6" rx="3" fill="#fff" />
            <rect x="84" y="118" width="34" height="4" rx="2" fill="#fff" opacity=".8" />
          </g>
        </g>
      )}
      {kind === 'flyer' && (
        <g>
          <rect x="70" y="36" width="92" height="130" rx="6" fill="#fff" stroke="#E2E8F0" transform="rotate(-8 116 100)" />
          <g transform="rotate(5 140 100)">
            <Graphic c={c} x={98} y={28} w={96} h={136} r={6} />
            <rect x="110" y="126" width="60" height="7" rx="3.5" fill="#fff" />
            <rect x="110" y="138" width="40" height="5" rx="2.5" fill="#fff" opacity=".8" />
            <rect x="110" y="40" width="30" height="30" rx="15" fill="#fff" opacity=".9" />
          </g>
        </g>
      )}
      {kind === 'sticker' && (
        <g>
          <circle cx="104" cy="104" r="46" fill="#fff" stroke="#E2E8F0" />
          <circle cx="104" cy="104" r="38" fill={c[1]} />
          <path d="M86 104 l12 12 l24 -26" stroke="#fff" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <g transform="rotate(14 172 96)">
            <rect x="140" y="62" width="66" height="66" rx="18" fill="#fff" stroke="#E2E8F0" />
            <rect x="147" y="69" width="52" height="52" rx="14" fill={c[3]} />
            <path d="M173 80 l6 12 13 2 -9 9 2 13 -12 -6 -12 6 2 -13 -9 -9 13 -2z" fill={c[0]} />
          </g>
        </g>
      )}
      {kind === 'banner' && (
        <g>
          <rect x="127" y="22" width="6" height="160" rx="3" fill="#94A3B8" />
          <rect x="100" y="178" width="60" height="8" rx="4" fill="#64748B" />
          <Graphic c={c} x={86} y={30} w={88} h={140} r={4} />
          <rect x="98" y="120" width="64" height="8" rx="4" fill="#fff" />
          <rect x="98" y="134" width="44" height="6" rx="3" fill="#fff" opacity=".8" />
          {[0, 1].map((i) => (
            <circle key={i} cx={92 + i * 76} cy={36} r="3" fill="#fff" />
          ))}
        </g>
      )}
      {kind === 'booklet' && (
        <g>
          <rect x="78" y="44" width="110" height="130" rx="6" fill="#fff" stroke="#E2E8F0" transform="rotate(-6 133 109)" />
          <Graphic c={c} x={84} y={34} w={104} h={136} r={6} />
          {Array.from({ length: 9 }).map((_, i) => (
            <circle key={i} cx="84" cy={46 + i * 14} r="4" fill="none" stroke="#475569" strokeWidth="2.5" />
          ))}
          <rect x="102" y="58" width="66" height="8" rx="4" fill="#fff" />
          <rect x="102" y="72" width="44" height="6" rx="3" fill="#fff" opacity=".8" />
        </g>
      )}
      {kind === 'invite' && (
        <g>
          <path d="M60 80 h140 v90 h-140z" fill="#fff" stroke="#E2E8F0" />
          <path d="M60 80 l70 50 l70 -50" fill="none" stroke="#E2E8F0" strokeWidth="2" />
          <g transform="rotate(-4 130 80)">
            <rect x="82" y="26" width="96" height="98" rx="4" fill="#FFFBF5" stroke={c[3]} strokeWidth="2" />
            <rect x="90" y="34" width="80" height="82" rx="2" fill="none" stroke={c[3]} strokeWidth="1" />
            <path d="M130 52 c-8 -12 -26 0 0 20 c26 -20 8 -32 0 -20z" fill={c[2]} />
            <rect x="104" y="84" width="52" height="5" rx="2.5" fill={c[0]} opacity=".7" />
            <rect x="112" y="94" width="36" height="4" rx="2" fill="#94A3B8" />
          </g>
        </g>
      )}
      {kind === 'menu' && (
        <g>
          <rect x="70" y="30" width="120" height="146" rx="8" fill="#fff" stroke="#E2E8F0" />
          <rect x="70" y="30" width="120" height="40" rx="8" fill={c[1]} />
          <rect x="86" y="44" width="58" height="9" rx="4.5" fill="#fff" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <rect x="86" y={84 + i * 22} width="56" height="6" rx="3" fill="#475569" />
              <rect x="86" y={93 + i * 22} width="36" height="4" rx="2" fill="#CBD5E1" />
              <rect x="154" y={84 + i * 22} width="22" height="6" rx="3" fill={c[0]} />
            </g>
          ))}
        </g>
      )}
      {kind === 'sign' && (
        <g>
          <rect x="54" y="52" width="152" height="96" rx="10" fill="#fff" stroke="#E2E8F0" strokeWidth="2" />
          <Graphic c={c} x={62} y={60} w={136} h={80} r={6} />
          <rect x="78" y="104" width="76" height="9" rx="4.5" fill="#fff" />
          <rect x="78" y="118" width="48" height="6" rx="3" fill="#fff" opacity=".8" />
          {[
            [62, 58],
            [198, 58],
            [62, 142],
            [198, 142],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="3" fill="#94A3B8" />
          ))}
        </g>
      )}
    </svg>
  );
}

export function Logo({ light, compact, tagline = 'gráfica online' }: { light?: boolean; compact?: boolean; tagline?: string }) {
  const gid = `pf-logo-${useId().replace(/:/g, '')}`;
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="h-9 w-9 shrink-0" aria-hidden>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2563EB" />
            <stop offset=".55" stopColor="#7C3AED" />
            <stop offset="1" stopColor="#D946EF" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill={`url(#${gid})`} />
        <path d="M18 46V18h16a10 10 0 0 1 0 20h-8" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="44" cy="46" r="5" fill="#FACC15" />
      </svg>
      {!compact && (
        <span className="leading-none">
          <span className={cls('block text-lg font-extrabold tracking-tight', light ? 'text-white' : 'text-ink')}>
            Print<span className={light ? 'text-sun-400' : 'text-royal-600'}>Flow</span>
          </span>
          <span className={cls('text-[10px] font-medium uppercase tracking-[.18em]', light ? 'text-white/60' : 'text-ink-muted')}>{tagline}</span>
        </span>
      )}
    </span>
  );
}
