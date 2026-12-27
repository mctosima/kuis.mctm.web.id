import { ImageOff, ImagePlus, LoaderCircle, RotateCw, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { id as words } from '../../strings';
import { HostButton, HostLink, listAddress } from '../HostButton';
import { later } from './parts';
import { accepted } from './picture.ts';
import { Note } from './QuestionForm';
import type { Work } from './usePictures';

const t = words.editor.image;
/** The teacher logs in, in another tab, and tries again. */
const LOGIN = ['login_required', 'not_host', 'other_account'];
const AGAIN = ['offline', 'failed', ...LOGIN];

interface Props {
  /** Whether the question has one. */
  has: boolean;
  /** Its address, or null while the server has no images. */
  src: string | null;
  /** The new one that is on its way. */
  work: Work | undefined;
  /** The server does not have it any more. */
  missing: string | undefined;
  /** Whether the server takes images. */
  on: boolean;
  onPick: (file: File) => void;
  onAgain: () => void;
  onCancel: () => void;
  onRemove: () => void;
}

/** The image of a question. Without images on the server there is nothing to choose, only one to take away. */
export function PictureField({ has, src, work, missing, on, onPick, onAgain, onCancel, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  /** The address that could not be loaded. */
  const [broken, setBroken] = useState<string | null>(null);
  if (!on && !has && !work) return null;
  const busy = work !== undefined && !work.problem;
  const why = work?.problem?.kind;
  return (
    <div role="group" id="q-image" tabIndex={-1} aria-label={t.title} aria-describedby={why || missing ? 'q-image-note' : undefined} className="mt-4">
      {has && !missing && (src && broken !== src ? (
        <img src={src} alt={t.title} onError={() => setBroken(src)} className="block max-h-72 max-w-full rounded-xl bg-white" />
      ) : (
        <p className="flex items-start gap-2 rounded-xl bg-tile p-4 text-pretty text-mute">
          <ImageOff aria-hidden className="mt-0.5 size-5 shrink-0" /> {src ? t.notShown : t.offShown}
        </p>
      ))}
      <div role="alert" id="q-image-note">
        {(why || missing) && (
          <div className="mt-2">
            <Note blocked>{why ? (t.problems[why] ?? t.problems.failed) : missing}</Note>
          </div>
        )}
      </div>
      <div className="mt-1 -ml-3 flex flex-wrap items-center">
        {on && why !== 'images_off' && (
          <HostButton id="q-image-pick" aria-disabled={busy} onClick={() => !busy && input.current!.click()} className="px-3! text-accent">
            <ImagePlus aria-hidden className="size-5" /> {has ? t.replace : why ? t.other : t.add}
          </HostButton>
        )}
        {why && AGAIN.includes(why) && (
          <HostButton onClick={() => (onAgain(), later('q-image-pick'))} className="px-3! text-accent">
            <RotateCw aria-hidden className="size-5" /> {words.host.retry}
          </HostButton>
        )}
        {why && LOGIN.includes(why) && (
          <HostLink href={listAddress} target="_blank" className="px-3! text-accent">
            {why === 'login_required' ? words.editor.login : words.settings.presets.switchAccount}
          </HostLink>
        )}
        {work && (
          <HostButton aria-label={busy ? t.cancelLabel : t.dismissLabel} onClick={() => (onCancel(), later('q-image-pick'))} className="px-3!">
            <X aria-hidden className="size-5" /> {words.host.cancel}
          </HostButton>
        )}
        {has && !work && (
          <HostButton onClick={onRemove} className="px-3! text-bad">
            <Trash2 aria-hidden className="size-5" /> {t.remove}
          </HostButton>
        )}
        <p role="status" className="flex items-center gap-2 text-mute not-empty:px-3">
          {busy && (
            <>
              <LoaderCircle aria-hidden className="size-5 shrink-0" /> {t.sending}
            </>
          )}
        </p>
      </div>
      <input
        ref={input}
        type="file"
        name="q-image"
        accept={accepted}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // so the same file can be chosen again
          if (file) onPick(file);
        }}
      />
    </div>
  );
}
