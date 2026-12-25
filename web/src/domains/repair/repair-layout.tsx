import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { useSidebar } from '@/shared/components/ui/sidebar';
import RepairNavigation from './components/repair-navigation';
import AuditStatus from './pages/audit/components/audit-status';
import RunControls from './pages/audit/components/run-controls';

export default function RepairLayout() {
  const { pathname } = useLocation();
  const [parameters] = useSearchParams();
  const { open, isMobile } = useSidebar();
  const isHistory = pathname === '/repair' && parameters.get('view') === 'history';
  const page = repairHeading(pathname, isHistory);

  return (
    <div className="flex min-w-0 flex-col gap-4 sm:gap-6">
      {isMobile || !open ? <RepairNavigation horizontal /> : null}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold sm:text-3xl tracking-[-0.045em] lg:text-4xl">
            {page.title}
          </h1>
          <p className="hidden text-sm text-muted-foreground sm:block">{page.subtitle}</p>
        </div>
        <RunControls />
      </header>
      <AuditStatus activeOnly={pathname !== '/repair' || isHistory} />
      <Outlet />
    </div>
  );
}

function repairHeading(path: string, isHistory: boolean) {
  if (isHistory)
    return { title: 'Run history', subtitle: 'Review past checks and repair submissions.' };
  if (path === '/repair/library')
    return {
      title: 'Library audit',
      subtitle: 'Read checks and recovery for your Sonarr and Radarr files.',
    };
  if (path === '/repair/reacquire')
    return {
      title: 'Recovery jobs',
      subtitle: 'Track replacement searches, downloads and imports.',
    };

  return {
    title: 'Broken entries',
    subtitle: 'Confirmed failures from library audits and provider checks.',
  };
}
