import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useSidebar } from '@/shared/components/ui/sidebar';
import { cn } from '@/shared/lib/classes';

const sections = [
  { path: '/repair/library', title: 'Library audit' },
  { path: '/repair', title: 'Broken entries' },
  { path: '/repair/reacquire', title: 'Recovery jobs' },
  { path: '/repair?view=history', title: 'Run history' },
];

export default function RepairNavigation({ horizontal = false }: { horizontal?: boolean }) {
  const { pathname } = useLocation();
  const [parameters] = useSearchParams();
  const { setOpenMobile } = useSidebar();
  const isHistory = pathname === '/repair' && parameters.get('view') === 'history';
  const current = isHistory ? '/repair?view=history' : pathname;

  return (
    <nav
      aria-label="Repair navigation"
      className={cn(
        horizontal
          ? 'grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:flex'
          : 'my-2 ml-5 flex flex-col border-l border-input',
      )}
    >
      {sections.map(({ path, title }) => (
        <Link
          key={path}
          to={path}
          aria-current={current === path ? 'page' : undefined}
          onClick={() => setOpenMobile(false)}
          className={cn(
            'relative py-2 text-[13px] transition-colors hover:text-foreground',
            horizontal ? 'flex-1 rounded-lg px-1 text-center' : 'pl-5',
            current === path ? 'font-semibold text-primary' : 'text-muted-foreground',
            horizontal && current === path && 'bg-card shadow-xs',
            !horizontal &&
              current === path &&
              'before:absolute before:top-1/2 before:-left-0.5 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-primary',
          )}
        >
          {title}
        </Link>
      ))}
    </nav>
  );
}
