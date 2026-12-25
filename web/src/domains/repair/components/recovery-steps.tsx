import { CheckCircle2, Circle, CircleDot } from 'lucide-react';
import { cn } from '@/shared/lib/classes';

const steps = ['Queued', 'Search', 'Download', 'Import', 'Read check'];
const stageIndex = new Map([
  ['queued', 0],
  ['resolving', 1],
  ['invalidating', 1],
  ['blocklisting', 1],
  ['searching', 1],
  ['waiting_for_grab', 1],
  ['waiting_for_download', 2],
  ['waiting_for_import', 3],
  ['ready', 4],
]);

type RecoveryStepsProps = { status: string; readState?: 'pending' | 'verified' | 'pack' };

export default function RecoverySteps({ status, readState }: RecoveryStepsProps) {
  const current = readState === 'verified' || readState === 'pack' ? steps.length : stageIndex.get(status);
  if (current === undefined) return null;

  const visible = readState ? steps : steps.slice(0, -1);
  return (
    <ol
      aria-label="Recovery progress"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs"
    >
      {visible.map((step, index) => {
        const isCurrent = current === index;
        const isComplete = current > index;
        const Icon = isComplete ? CheckCircle2 : Circle;
        return (
          <li
            key={step}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'flex items-center gap-1.5 text-muted-foreground',
              isComplete && 'text-success-foreground',
              isCurrent && 'font-medium text-info-foreground',
            )}
          >
            {isCurrent ? <CircleDot className="size-4" /> : <Icon className="size-4" />}
            {readState === 'pack' && step === 'Read check' ? 'Pack sample' : step}
          </li>
        );
      })}
    </ol>
  );
}
