import {
  CheckCircle2,
  PackageCheck,
  Clock3,
  LoaderCircle,
  Pause,
  TriangleAlert,
} from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';

export default function RepairStatus({ status }: { status: string }) {
  if (status === 'ready')
    return (
      <Badge variant="info">
        <PackageCheck data-icon="inline-start" />
        Imported
      </Badge>
    );

  if (['broken', 'failed', 'needs_attention', 'attention'].includes(status))
    return (
      <Badge variant="destructive">
        <TriangleAlert data-icon="inline-start" />
        {statusLabel(status)}
      </Badge>
    );

  if (['healthy', 'readable', 'pack_verified', 'resolved', 'completed', 'Submission complete'].includes(status))
    return (
      <Badge variant="success">
        <CheckCircle2 data-icon="inline-start" />
        {statusLabel(status)}
      </Badge>
    );

  if (['suspended', 'retry_scheduled', 'stale'].includes(status))
    return (
      <Badge variant="warning">
        <Pause data-icon="inline-start" />
        {statusLabel(status)}
      </Badge>
    );

  if (
    [
      'running',
      'repairing',
      'resolving',
      'invalidating',
      'blocklisting',
      'searching',
      'waiting_for_grab',
      'waiting_for_download',
      'waiting_for_import',
    ].includes(status)
  )
    return (
      <Badge variant="info">
        <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" />
        {statusLabel(status)}
      </Badge>
    );

  return (
    <Badge variant="secondary">
      <Clock3 data-icon="inline-start" />
      {statusLabel(status) || 'pending'}
    </Badge>
  );
}

export function statusLabel(status: string): string {
  if (status === 'waiting_for_download') return 'Downloading';
  if (status === 'waiting_for_grab') return 'Awaiting grab';
  if (status === 'waiting_for_import') return 'Awaiting import';
  if (status === 'ready') return 'Imported';
  if (status === 'needs_attention') return 'Needs review';
  if (status === 'unknown') return 'Inconclusive';

  return status.charAt(0).toUpperCase() + status.slice(1).replaceAll('_', ' ');
}
