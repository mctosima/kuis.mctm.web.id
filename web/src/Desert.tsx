/** Desert at dusk from docs/11-brand.md, drawn from its center so wider screens only see more of it. The sky is the parent's background. */
export function Desert({ className }: { className?: string }) {
  return (
    <svg viewBox="-800 0 1600 184" preserveAspectRatio="xMidYMax slice" aria-hidden className={`overflow-visible ${className ?? ''}`}>
      <circle className="fill-sun" cx="0" cy="62" r="118" />
      <path
        className="fill-mesa"
        d="M-222 130L-214 62H-166L-162 78H-142L-132 130ZM128 130L138 84H156L160 70H206L216 130ZM-640 130L-622 50H-520L-512 74H-462L-444 130ZM430 130L446 64H480L486 44H590L608 130Z"
      />
      <path className="fill-dune" d="M-800 116Q-600 92-400 112T0 108T400 112T800 104V184H-800Z" />
      <path className="fill-ground" d="M-800 140Q-600 150-400 136T0 138T400 132T800 142V184H-800Z" />
      <g className="stroke-cactus" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {['translate(-142 142)', 'translate(154 140) scale(.75)', 'translate(-360 142) scale(1.2)', 'translate(330 140)'].map((place) => (
          <g key={place} transform={place}>
            <path d="M0 6V-46" strokeWidth="11" />
            <path d="M0-18H13Q16-18 16-21V-34M0-12H-12Q-15-12-15-15V-24" strokeWidth="7" />
          </g>
        ))}
      </g>
    </svg>
  );
}
