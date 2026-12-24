import type { ReactNode } from 'react';

interface Props {
  className?: string;
  /** Where the sun sits, left or right of the middle. */
  sun?: number;
  /** Leaves out the far mesas and the cacti, where text would end up in front of them. */
  open?: boolean;
  /** Something that stands on the ground, drawn in the same coordinates. */
  children?: ReactNode;
}

/**
 * Desert at dusk from docs/11-brand.md, drawn from its center so wider screens only see more of it. The sky is the parent's background,
 * and the ground continues below the picture, so the parent has to clip it.
 */
export function Desert({ className, sun = 0, open = false, children }: Props) {
  return (
    <svg viewBox="-800 0 1600 184" preserveAspectRatio="xMidYMax slice" aria-hidden className={`overflow-visible ${className ?? ''}`}>
      <circle className="fill-sun" cx={sun} cy="62" r="118" />
      {!open && (
        <path
          className="fill-mesa"
          d="M-222 130L-214 62H-166L-162 78H-142L-132 130ZM128 130L138 84H156L160 70H206L216 130ZM-640 130L-622 50H-520L-512 74H-462L-444 130ZM430 130L446 64H480L486 44H590L608 130Z"
        />
      )}
      <path className="fill-dune" d="M-800 116Q-600 92-400 112T0 108T400 112T800 104V184H-800Z" />
      <path className="fill-ground" d="M-800 140Q-600 150-400 136T0 138T400 132T800 142V600H-800Z" />
      {!open && (
        <g className="stroke-cactus" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {['translate(-142 142)', 'translate(154 140) scale(.75)', 'translate(-360 142) scale(1.2)', 'translate(330 140)'].map((place) => (
            <g key={place} transform={place}>
              <path d="M0 6V-46" strokeWidth="11" />
              <path d="M0-18H13Q16-18 16-21V-34M0-12H-12Q-15-12-15-15V-24" strokeWidth="7" />
            </g>
          ))}
        </g>
      )}
      {children}
    </svg>
  );
}

/** Somewhere to gather while the class comes in. For inside a Desert. */
export function Campfire() {
  return (
    <g transform="translate(0 168)">
      <path className="fill-flame" d="M0 0C-15 0-21-11-15-23C-13-17-10-16-9-19C-11-30-2-35 1-46C4-35 17-29 16-14C15-5 9 0 0 0Z" />
      <path className="fill-ember" d="M0 0C-7 0-10-6-6-12C-4-16 0-18 1-24C4-17 10-14 9-7C8-2 5 0 0 0Z" />
      <path className="stroke-cactus" d="M-24 5L24-5M24 5L-24-5" strokeWidth="9" strokeLinecap="round" />
    </g>
  );
}
