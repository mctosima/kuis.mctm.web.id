import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { page, QuestionBody, QuestionHeader, QuestionImage } from '../../player/Question';
import { RichText } from '../../rich/RichText';
import { cn } from '../../shared';
import { id } from '../../strings';
import type { PhoneRules } from '../../types';
import { HostButton } from '../HostButton';
import { Modal } from '../Modal';
import type { Question } from './questions.ts';

const t = id.editor.preview;

interface Props {
  question: Question;
  index: number;
  total: number;
  phone: PhoneRules;
  /** The address of its image. */
  image: string | null;
}

/** The player's own screen, only to look at. It scrolls like a phone, so without a scrollbar that would take some of its width. */
function Screen({ question: q, index, total, phone, image, className }: Props & { className: string }) {
  const or = (text: string, hint: string): ReactNode => (text.trim() ? <RichText text={text} /> : <span className="text-mute">{hint}</span>);
  return (
    // The scroller itself is not inert, or the wheel would not reach it.
    <div role="group" aria-label={t.title} className={cn('overflow-y-auto bg-surface [scrollbar-width:none]', className)}>
      <div inert data-preview className={cn(page, 'min-h-full')}>
        <QuestionHeader multiplier={phone.multiplier} deadline={null} still={phone.time_limit}>
          {id.questionOf(index + 1, total)}
        </QuestionHeader>
        <QuestionBody text={or(q.text, id.editor.text)} image={image && <QuestionImage src={image} />} options={q.options.map((option, i) => or(option, t.option(i)))} lettersOnly={!phone.question_on_phone} />
      </div>
    </div>
  );
}

/** A phone of 360 pixels wide, made smaller by --s. As a whole, so that every line breaks where it does on a real one. className sets --s and --room, the height that is free. */
function Phone({ className, ...rest }: Props & { className: string }) {
  return (
    <div className={cn('h-[calc(var(--h)*var(--s))] w-[calc(23.5rem*var(--s))] shrink-0 [--h:min(48rem,var(--room)/var(--s))]', className)}>
      <div className="h-(--h) w-[23.5rem] origin-top-left scale-(--s) rounded-[2.25rem] bg-cactus p-2 dark:ring-1 dark:ring-line">
        <Screen {...rest} className="h-full rounded-[1.75rem]" />
      </div>
    </div>
  );
}

/** Beside the question, in windows that are wide enough. */
export function PreviewColumn(props: Props) {
  const hidden = !props.phone.question_on_phone;
  return (
    <div className="sticky top-20 col-start-3 row-start-1 [--s:0.8] max-xl:hidden min-[90rem]:[--s:0.9]">
      <div className="sky-ink w-[calc(23.5rem*var(--s))] pb-2 text-center">
        <p className="font-semibold">{t.title}</p>
        {hidden && <p className="text-pretty">{t.lettersOnly}</p>}
      </div>
      <Phone {...props} className={hidden ? '[--room:calc(100dvh-11.5rem)]' : '[--room:calc(100dvh-8.5rem)]'} />
    </div>
  );
}

/** full: on a real phone it takes the whole screen, at its real size. */
export function PreviewDialog({ full, onClose, ...props }: Props & { full: boolean; onClose: () => void }) {
  const hidden = !props.phone.question_on_phone;
  return (
    <Modal label={t.title} full={full} onClose={onClose}>
      <div className={cn('flex flex-col', full ? 'h-full' : 'items-center')}>
        <div className={cn('flex w-full items-center justify-between gap-3', full ? 'bg-bar pt-[env(safe-area-inset-top)] pr-1 pl-5' : 'pb-4')}>
          <div className={cn('min-w-0', full && 'py-2')}>
            <h2 className={cn('font-semibold text-balance', !full && 'text-xl')}>{t.title}</h2>
            {hidden && <p className="text-pretty text-mute">{t.lettersOnly}</p>}
          </div>
          <HostButton onClick={onClose} className={cn('shrink-0 px-3! text-accent', !full && '-mr-3')}>
            <X aria-hidden className="size-5" /> {t.close}
          </HostButton>
        </div>
        {full ? <Screen {...props} className="min-h-0 flex-1" /> : <Phone {...props} className={cn('[--s:0.85]', hidden ? '[--room:calc(100dvh-13rem)]' : '[--room:calc(100dvh-11rem)]')} />}
      </div>
    </Modal>
  );
}
