import { ImagePlus, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { Picture } from '../../player/Picture';
import { cn } from '../../shared';
import { id } from '../../strings';
import { HostButton, HostLink } from '../HostButton';
import { Note } from './QuestionForm';
import { refusedAccount, type Upload } from './uploads.ts';

const t = id.editor.image;
const button = 'px-3! text-accent';

interface Props {
  /** The address of the image, when the question has one. */
  src?: string;
  upload?: Upload;
  /** The server does not know the image. */
  unknown: boolean;
  /** Where to log in again. */
  address: string;
  /** Missing while images are off. */
  onFile?: (file: File) => void;
  onCancel: () => void;
  onRemove: () => void;
}

/** The image of a question, or the way to add one. */
export function ImageField({ src, upload, unknown, address, onFile, onCancel, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current!.click();
  const failed = upload?.failed;
  const login = failed && refusedAccount.includes(failed);
  return (
    <div id="q-image" role="group" aria-label={id.questionImage} tabIndex={-1} className="mt-3">
      {/* No HEIC here: an iPhone then hands over its photos as JPEG. */}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // so the same file can be chosen again
          if (file) onFile?.(file);
        }}
      />
      {(src || upload?.failed === null) && (
        <div className="relative w-fit max-w-full min-w-48">
          {src ? (
            <div className={cn('flex h-52 items-center', upload && 'opacity-40')}>
              <Picture key={src} src={src} className="max-h-full max-w-full" />
            </div>
          ) : <div className="h-52 w-72 max-w-full rounded-xl bg-tile" />}
          {upload?.failed === null && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="flex items-center gap-2 rounded-full bg-tile px-4 py-2 font-medium">
                <LoaderCircle aria-hidden className="size-5 shrink-0" /> {t.uploading}
              </span>
            </div>
          )}
        </div>
      )}
      <div role="alert">
        {failed && (
          <div className="mt-2">
            <Note blocked>{t.problems[failed] ?? t.problems.failed}</Note>
          </div>
        )}
        {unknown && !upload && (
          <div className="mt-2">
            <Note blocked>{id.editor.issues.image_unknown}</Note>
          </div>
        )}
      </div>
      <div className="mt-1 -ml-3 flex flex-wrap items-center">
        {login && (
          <HostLink href={address} target="_blank" className={button}>
            {id.editor.login}
          </HostLink>
        )}
        {upload?.again && (
          <HostButton onClick={upload.again} className={button}>
            <RefreshCw aria-hidden className="size-5" /> {t.again}
          </HostButton>
        )}
        {upload ? (
          <>
            {failed && !login && (
              <HostButton onClick={choose} className={button}>
                <ImagePlus aria-hidden className="size-5" /> {t.other}
              </HostButton>
            )}
            <HostButton key="cancel" onClick={onCancel} className="px-3!">
              {t.cancel}
            </HostButton>
          </>
        ) : src || unknown ? (
          <>
            {onFile && (
              <HostButton aria-label={t.replaceLabel} onClick={choose} className={button}>
                <RefreshCw aria-hidden className="size-5" /> {t.replace}
              </HostButton>
            )}
            <HostButton aria-label={t.removeLabel} onClick={onRemove} className="px-3! text-bad">
              <Trash2 aria-hidden className="size-5" /> {id.editor.delete}
            </HostButton>
          </>
        ) : (
          <>
            <HostButton onClick={choose} className={button}>
              <ImagePlus aria-hidden className="size-5" /> {t.add}
            </HostButton>
            <span className="text-mute max-lg:hidden">{t.hint}</span>
          </>
        )}
      </div>
    </div>
  );
}
