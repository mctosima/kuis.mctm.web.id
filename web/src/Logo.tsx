import { id } from './strings';

/** The Khuizzz logo from design/brand/logo.svg. Its colors follow light and dark mode through index.css. */
export function Logo({ className }: { className?: string }) {
  return (
    <div className={className} translate="no">
      <svg viewBox="-342 -243 684 353" role="img" aria-label={id.appName} className="w-full">
        <path className="fill-logo-bubble" d="M-300-149H300Q340-149 340-109V11Q340 51 300 51H-160L-228 109V51H-300Q-340 51-340 11V-109Q-340-149-300-149Z" />
        <g transform="translate(0 -159) scale(6.4)">
          <HatShape />
        </g>
        <path className="fill-logo-name" d="M-202.8-62.8L-180.1-21.6L-173.5-21.6L-173.5 0L-209.6 0L-229.4-40.9L-235.4-35.9L-235.4-21.6L-229.1-21.6L-229.1 0L-279 0L-279-21.6L-272.4-21.6L-272.4-81L-279-81L-279-102.7L-229.1-102.7L-229.1-81L-235.4-81L-235.4-63.6L-215-81L-223.3-81L-223.3-102.7L-174.2-102.7L-174.2-81L-180.8-81L-202.8-62.8M-87.2-21.6L-81.4-21.6L-81.4 0L-123.1 0L-123.1-21.6L-117.5-21.6L-117.5-43.3Q-117.5-47.7-119.4-49.7Q-121.2-51.7-124.9-51.7Q-132.9-51.7-132.9-43.3L-132.9-21.6L-127.3-21.6L-127.3 0L-169 0L-169-21.6L-163.2-21.6L-163.2-81L-169-81L-169-102.7L-132.9-102.7L-132.9-63.1Q-128-69.2-122.3-72.2Q-116.6-75.2-109.1-75.2Q-98.1-75.2-92.7-68.4Q-87.2-61.5-87.2-49.5L-87.2-21.6M3.9-21.6L9.7-21.6L9.7 0L-26.5 0L-26.5-10.3Q-36 1.8-50.2 1.8Q-61.2 1.8-66.7-5Q-72.1-11.9-72.1-23.9L-72.1-51.7L-77.9-51.7L-77.9-73.4L-41.8-73.4L-41.8-30.1Q-41.8-25.7-39.9-23.7Q-38-21.6-34.1-21.6Q-30.3-21.6-28.4-23.7Q-26.5-25.7-26.5-30.1L-26.5-51.7L-33.6-51.7L-33.6-73.4L3.9-73.4L3.9-21.6M46.7-80.7L19.7-80.7L19.7-102.7L46.7-102.7L46.7-80.7M55.4 0L13.4 0L13.4-21.6L19.2-21.6L19.2-51.7L13.4-51.7L13.4-73.4L49.6-73.4L49.6-21.6L55.4-21.6L55.4 0M129.8 0L58.5 0L58.5-19.7L90.8-51.7L79-51.7L79-47L59.3-47L59.3-73.4L128.6-73.4L128.6-54.5L97.2-21.6L109.9-21.6L109.9-29L129.8-29L129.8 0M204.8 0L133.5 0L133.5-19.7L165.7-51.7L154-51.7L154-47L134.3-47L134.3-73.4L203.6-73.4L203.6-54.5L172.2-21.6L184.9-21.6L184.9-29L204.8-29L204.8 0M279.8 0L208.5 0L208.5-19.7L240.7-51.7L229-51.7L229-47L209.3-47L209.3-73.4L278.6-73.4L278.6-54.5L247.2-21.6L259.8-21.6L259.8-29L279.8-29" />
      </svg>
      <p lang="en" className="mt-3 whitespace-nowrap text-mute">
        {id.tagline}
      </p>
    </div>
  );
}

function HatShape() {
  return (
    <>
      <path className="fill-logo-hat" d="M-9 0C-9-9-7-13-3.5-13-1.5-13-1-11.5 0-11.5S1.5-13 3.5-13C7-13 9-9 9 0Z" />
      <path className="fill-logo-band" d="M-9.2-3.6H9.2L9.4 0H-9.4Z" />
      <path className="fill-logo-hat" d="M-18-3.5C-15 0-9-.6 0-.6S15 0 18-3.5C18.5 2.5 10 4.5 0 4.5S-18.5 2.5-18-3.5Z" />
    </>
  );
}

/** The hat from the logo, worn by whoever is in first place. */
export function Hat({ className }: { className?: string }) {
  return (
    <svg viewBox="-19 -14 38 19" aria-hidden className={className}>
      <HatShape />
    </svg>
  );
}
