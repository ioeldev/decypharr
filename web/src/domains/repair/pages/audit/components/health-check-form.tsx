import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LibraryBig, LoaderCircle, Play, Server, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/shared/components/ui/field';
import { NativeSelect, NativeSelectOption } from '@/shared/components/ui/native-select';
import LoadingState from '@/shared/components/loading-state';
import CheckOption from './check-option';
import { cn } from '@/shared/lib/classes';
import ActionMessage from '@/shared/components/action-message';
import { request } from '@/shared/api/client';
import { repairConfigQuery, repairKeys, repairStatusQuery } from '../../../repair.queries';

export default function HealthCheckForm({ onStarted }: { onStarted: () => void }) {
  const [mode, setMode] = useState<'library' | 'provider'>();
  const [autoRepair, setAutoRepair] = useState<boolean>();
  const [verifyContent, setVerifyContent] = useState<boolean>();
  const [protocol, setProtocol] = useState('all');
  const config = useQuery(repairConfigQuery());
  const status = useQuery(repairStatusQuery());
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: (fields: FormData) =>
      request('api/repair/run', {
        method: 'POST',
        json: {
          library_audit: fields.get('mode') === 'library',
          ignore_last_checked: fields.has('ignore_last_checked'),
          auto_repair: fields.has('auto_repair'),
          unrestrict_link: true,
          verify_content: fields.has('verify_content'),
          protocol: fields.get('protocol') ?? 'all',
        },
      }).then(() => 'Health check started.'),
    onSuccess: onStarted,
    onSettled: () => queryClient.invalidateQueries({ queryKey: repairKeys.all }),
  });

  if (config.isPending) return <LoadingState label="Loading repair configuration…" />;
  if (config.isError && !config.data) return <p role="alert">{config.error.message}</p>;

  const settings = config.data;
  const isLibrary = mode ? mode === 'library' : Boolean(settings.library_audit);
  const willRepair = autoRepair ?? Boolean(settings.auto_repair);
  const hasActiveRun = Boolean(status.data?.active_run);

  return (
    <form
      className="flex flex-1 flex-col gap-5 px-5 pb-6 sm:px-6"
      onSubmit={(event) => {
        event.preventDefault();
        action.mutate(new FormData(event.currentTarget));
      }}
    >
      <FieldGroup className="gap-5">
        <FieldSet>
          <FieldLegend>What should be checked?</FieldLegend>
          <FieldLabel className="has-checked:border-primary has-checked:bg-accent">
            <Field orientation="horizontal" className="gap-3 p-4!">
              <input
                type="radio"
                name="mode"
                value="library"
                checked={isLibrary}
                onChange={() => setMode('library')}
                className="order-last size-4 shrink-0 accent-primary"
              />
              <LibraryBig className="size-5 shrink-0 text-primary" />
              <span className="flex-1">
                Library audit
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Read the first 64 KiB of each imported Sonarr and Radarr file, including symlinks.
                </span>
              </span>
            </Field>
          </FieldLabel>
          <FieldLabel className="has-checked:border-primary has-checked:bg-accent">
            <Field orientation="horizontal" className="gap-3 p-4!">
              <input
                type="radio"
                name="mode"
                value="provider"
                checked={!isLibrary}
                onChange={() => setMode('provider')}
                className="order-last size-4 shrink-0 accent-primary"
              />
              <Server className="size-5 shrink-0 text-primary" />
              <span className="flex-1">
                Provider check
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Check tracked torrents and Usenet entries through their providers.
                </span>
              </span>
            </Field>
          </FieldLabel>
        </FieldSet>
        {isLibrary ? null : (
          <Field>
            <FieldLabel htmlFor="field-protocol">Protocol</FieldLabel>
            <NativeSelect
              id="field-protocol"
              name="protocol"
              value={protocol}
              onChange={(event) => setProtocol(event.target.value)}
            >
              <NativeSelectOption value="all">All protocols</NativeSelectOption>
              <NativeSelectOption value="torrent">Torrent</NativeSelectOption>
              <NativeSelectOption value="nzb">Usenet</NativeSelectOption>
            </NativeSelect>
          </Field>
        )}
        <div className="divide-y border-y">
          <CheckOption
            label="Include recently checked entries"
            name="ignore_last_checked"
            description="Include files that would normally be skipped."
          />
          <CheckOption
            label="Automatically repair"
            name="auto_repair"
            description="Ask Sonarr or Radarr for replacements."
            checked={willRepair}
            onCheckedChange={setAutoRepair}
          />
          {isLibrary || protocol === 'torrent' ? null : (
            <CheckOption
              label="Verify NZB content"
              name="verify_content"
              description="Read Usenet content to verify it is available."
              checked={verifyContent ?? Boolean(settings.verify_content)}
              onCheckedChange={setVerifyContent}
            />
          )}
        </div>
      </FieldGroup>
      <div
        className={cn(
          'flex items-start gap-3 rounded-xl p-4 text-sm',
          willRepair
            ? 'bg-warning-foreground/10 text-warning-foreground'
            : 'bg-accent text-accent-foreground',
        )}
        role="status"
      >
        {willRepair ? (
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        ) : (
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        )}
        <p>
          {willRepair
            ? 'Automatic repair may remove and replace files through Sonarr or Radarr.'
            : 'Check only. No replacements will be requested.'}
          {willRepair && isLibrary && settings.replace_whole_season
            ? ' One confirmed failure can replace an entire season.'
            : null}
        </p>
      </div>
      {hasActiveRun ? (
        <p className="text-sm text-muted-foreground">
          A health check is already running. Stop it or wait for it to finish before starting
          another.
        </p>
      ) : null}
      <ActionMessage state={action} />
      <Button
        className="mt-auto"
        size="lg"
        type="submit"
        disabled={action.isPending || hasActiveRun || !status.data}
      >
        {action.isPending ? (
          <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" />
        ) : (
          <Play data-icon="inline-start" />
        )}
        {action.isPending ? 'Starting…' : 'Start health check'}
      </Button>
      {status.isError ? <p role="alert">{status.error.message}</p> : null}
    </form>
  );
}
