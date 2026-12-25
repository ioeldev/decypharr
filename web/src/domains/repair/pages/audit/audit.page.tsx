import { useSearchParams } from 'react-router-dom';
import BrokenEntries from './components/broken-entries';
import RunHistory from './components/run-history';
import RepairMaintenance from './components/repair-maintenance';

export default function AuditPage() {
  const [parameters] = useSearchParams();

  if (parameters.get('view') === 'history') return <RunHistory />;

  return (
    <>
      <BrokenEntries />
      <details className="rounded-lg border bg-card">
        <summary className="cursor-pointer px-5 py-4 text-sm font-medium">
          Repair maintenance
        </summary>
        <div className="border-t">
          <RepairMaintenance />
        </div>
      </details>
    </>
  );
}
