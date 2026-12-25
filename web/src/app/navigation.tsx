import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  ChartNoAxesCombined,
  CloudLightning,
  Download,
  FileText,
  FolderOpen,
  LayoutGrid,
  Settings2,
} from 'lucide-react';
import { appUrl } from '@/shared/api/client';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/shared/components/ui/sidebar';
import RepairNavigation from '@/domains/repair/components/repair-navigation';
import VersionBadge from './components/version-badge';

const links = [
  { path: '/', title: 'Dashboard', icon: LayoutGrid },
  { path: '/download', title: 'Download', icon: Download },
  { path: '/browse', title: 'Browse', icon: FolderOpen },
  { path: '/repair', title: 'Repair', icon: Activity, landing: '/repair/library' },
  { path: '/stats', title: 'Statistics', icon: ChartNoAxesCombined },
];

export default function Navigation() {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar>
      <SidebarHeader className="px-5 py-6">
        <Link
          className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-foreground"
          to="/"
          onClick={() => setOpenMobile(false)}
        >
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
            <CloudLightning className="size-[22px]" />
          </span>
          Decypharr
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="gap-2 px-3">
          <SidebarGroupLabel className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
            Workspace
          </SidebarGroupLabel>
          <nav aria-label="Main navigation">
            <SidebarMenu className="gap-1">
              {links.map(({ path, title, icon: Icon, landing }) => (
                <SidebarMenuItem key={path}>
                  <SidebarMenuButton
                    asChild
                    isActive={path === '/' ? pathname === path : pathname.startsWith(path)}
                  >
                    <NavLink
                      to={landing ?? path}
                      end={path === '/'}
                      onClick={() => setOpenMobile(false)}
                    >
                      <Icon />
                      <span>{title}</span>
                    </NavLink>
                  </SidebarMenuButton>
                  {path === '/repair' && pathname.startsWith('/repair') ? (
                    <RepairNavigation />
                  ) : null}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-4 p-3">
        <SidebarMenu className="gap-1">
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <a href={appUrl('debug/logs')} target="_blank" rel="noreferrer">
                <FileText />
                Logs
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={pathname === '/settings'}>
              <NavLink to="/settings" onClick={() => setOpenMobile(false)}>
                <Settings2 />
                Settings
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="flex items-center justify-between gap-1 border-t px-3 py-3 text-xs text-muted-foreground">
          <span>Version</span>
          <VersionBadge />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
