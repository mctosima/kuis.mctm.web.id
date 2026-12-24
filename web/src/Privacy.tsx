import type { MouseEvent, ReactNode } from 'react';
import { Logo } from './Logo';
import { id } from './strings';

const t = id.privacy;

/** Returns to the join page with its code, or to the login page. Only a page opened by itself uses the link. */
function goBack(event: MouseEvent) {
  if (history.length < 2 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  history.back();
}

/** What Khuizzz stores. Keep it true: change it together with whatever is stored, shared, or deleted. */
export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))]">
      <Logo className="w-40 [&>p]:hidden" />
      <h1 className="mt-8 text-4xl font-bold text-balance">{t.title}</h1>
      <p className="mt-4 text-xl text-pretty">{t.summary}</p>
      {t.sections.map(({ title, intro, points }) => (
        <Section key={title} title={title}>
          {intro && <p className="mt-2 text-pretty">{intro}</p>}
          <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-mute">
            {points.map((point) => (
              <li key={point} className="text-pretty">
                {point}
              </li>
            ))}
          </ul>
        </Section>
      ))}
      <Section title={t.deletion}>
        <p className="mt-2 text-pretty">{t.keeping}</p>
        <p className="mt-3 text-pretty">{t.request}</p>
        <a href="https://www.mctm.web.id/contact" className="mt-2 inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
          {t.contact}
        </a>
      </Section>
      <p className="mt-10 text-mute">{t.updated}</p>
      <a href="/" onClick={goBack} className="mt-2 inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
        {t.back}
      </a>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 text-lg">
      <h2 className="text-2xl font-bold text-balance">{title}</h2>
      {children}
    </section>
  );
}
