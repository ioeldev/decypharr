import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { requestJson } from '@/shared/api/client';
import ActionMessage from '@/shared/components/action-message';
import { Button } from '@/shared/components/ui/button';
import { repairKeys } from '../../../repair.queries';

const previewSchema = z.object({ ids: z.array(z.string()) });
const resultSchema = z.object({ cancelled: z.number().int(), skipped: z.number().int() });

export default function ClearRepairQueue() {
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: clearRepairQueue,
    onSettled: () => queryClient.invalidateQueries({ queryKey: repairKeys.all }),
  });

  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button variant="destructive" size="sm" disabled={action.isPending} onClick={() => action.mutate()}>
          {action.isPending ? 'Clearing…' : 'Clear Repair Queue'}
        </Button>
      </div>
      <ActionMessage state={action} />
    </div>
  );
}

async function clearRepairQueue(): Promise<string> {
  const preview = previewSchema.parse(await requestJson('api/arr/reacquire/queue/clear'));
  if (preview.ids.length === 0) return 'No queued repairs or scheduled retries can be cancelled.';

  const confirmed = confirm(
    `Cancel ${preview.ids.length} queued repairs and scheduled retries? Active recoveries will continue. Cancelled jobs stay in history and library findings are kept. Future automatic repairs may queue these files again.`,
  );
  if (!confirmed) return 'Queue unchanged.';

  const result = resultSchema.parse(await requestJson('api/arr/reacquire/queue/clear', {
    method: 'POST',
    json: { ids: preview.ids },
  }));
  return `${result.cancelled} repair jobs cancelled. ${result.skipped} jobs skipped because they changed or are no longer eligible.`;
}
