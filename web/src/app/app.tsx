import { Outlet, useLocation, useNavigation } from 'react-router-dom';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/shared/components/ui/sidebar';
import { BookOpen, ChevronRight } from 'lucide-react';
import ThemeToggle from './components/theme-toggle';
import { TooltipProvider } from '@/shared/components/ui/tooltip';
import Navigation from './navigation';

const sectionTitles: Record<string, string> = {
  download: 'Download',
  browse: 'Library',
  repair: 'Repair',
  settings: 'Settings',
  stats: 'Statistics',
};
export default function App() {
  const navigation = useNavigation();
  const { pathname } = useLocation();
  const sectionTitle = sectionTitles[pathname.split('/')[1] ?? ''] ?? 'Dashboard';
  return (
    <TooltipProvider>
      <SidebarProvider>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:bg-background focus:p-3"
        >
          Skip to content
        </a>
        <Navigation />
        <SidebarInset className="min-w-0">
          <header className="flex h-16 shrink-0 items-center gap-2 border-b px-3 text-sm text-muted-foreground md:px-6 lg:px-9">
            <SidebarTrigger />
            <span className="ml-1 hidden sm:inline">Workspace</span>
            <ChevronRight className="hidden size-3.5 sm:block" />
            <span className="font-medium text-foreground">{sectionTitle}</span>
            <a
              className="ml-auto flex items-center gap-2 rounded-lg px-2 py-1.5 hover:text-foreground"
              aria-label="Documentation"
              href="https://docs.decypharr.com/"
              target="_blank"
              rel="noreferrer"
            >
              <BookOpen className="size-4" />
              <span className="hidden sm:inline">Documentation</span>
            </a>
            <ThemeToggle />
          </header>
          <div
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full min-w-0 max-w-[96rem] flex-1 px-4 py-6 md:px-6 lg:px-9 lg:py-8"
            aria-busy={navigation.state !== 'idle'}
          >
            <Outlet />
          </div>
          <footer className="flex flex-wrap gap-4 px-4 py-6 text-xs text-muted-foreground lg:px-9">
            <span className="mr-auto">Decypharr</span>
            <a href="https://github.com/sirrobot01/decypharr">GitHub</a>
            <a href="https://sponsor.decypharr.com">Sponsor</a>
          </footer>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
