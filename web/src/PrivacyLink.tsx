import { cn } from './shared';
import { id } from './strings';

export function PrivacyLink({ className }: { className?: string }) {
  return (
    <a href="/privasi" className={cn('inline-flex min-h-11 items-center text-mute underline', className)}>
      {id.privacy.link}
    </a>
  );
}
