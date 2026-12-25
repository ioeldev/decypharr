import RecoveryOverview from './components/recovery-overview';
import { RotateCw, Search } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { objectValue, stringValue } from '@/shared/api/json-response';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/shared/components/ui/empty';
import FindingFilters from './components/finding-filters';
import LoadingState from '@/shared/components/loading-state';
import { Button } from '@/shared/components/ui/button';
import { Input } from '@/shared/components/ui/input';
import { NativeSelectOption, NativeSelect } from '@/shared/components/ui/native-select';
import { libraryFindingsQuery } from '../../repair.queries';
import { readPreference, savePreference } from '../../../../shared/browser/preferences';
import { useEffect, useState } from 'react';
import LatestAudit from './components/latest-audit';
import { useQuery } from '@tanstack/react-query';
import Pagination from '../../../../shared/components/pagination';
import {
  findingGroup,
  type FindingFilter,
  type LibraryFinding as Finding,
} from './library-findings';
import FindingGroup from './components/finding-group';

export default function LibraryPage() {
  const location = useLocation();
  const initialSearch = stringValue(objectValue(location.state).findingSearch);
  const [filter, setFilter] = useState<FindingFilter>('all');
  const [query, setQuery] = useState<string>(initialSearch);
  const sortKey = `decypharr.libraryRepair.sort:${new URL(document.baseURI).pathname}`;
  const [sort, setSort] = useState(() => {
    const saved = readPreference(sortKey);
    return saved && ['changed', 'checked', 'name', 'retry'].includes(saved) ? saved : 'changed';
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(query);
  useEffect(() => {
    if (search === query) return;
    const timer = setTimeout(() => {
      setSearch(query);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, search]);
  const snapshot = useQuery(libraryFindingsQuery({ page, search, status: filter, sort }));
  const groups = new Map<string, Finding[]>();
  for (const finding of snapshot.data?.findings ?? []) {
    const key = findingGroup(finding);
    const group = groups.get(key);
    if (group) {
      group.push(finding);
      continue;
    }

    groups.set(key, [finding]);
  }
  const totalPages = Math.max(
    1,
    Math.ceil((snapshot.data?.total ?? 0) / (snapshot.data?.limit ?? 50)),
  );
  const currentPage = snapshot.data?.page ?? page;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="mb-1 grid gap-2 sm:mb-3 sm:gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <LatestAudit />
        <RecoveryOverview />
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:gap-y-4">
        <h2 className="mr-auto text-xl font-semibold max-sm:sr-only">Library findings</h2>
        <div className="relative w-full max-sm:order-first max-sm:basis-[calc(100%-3.25rem)] sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="pl-10"
            aria-label="Search findings"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search title, path or error"
          />
        </div>
        <NativeSelect
          className="min-w-0 max-sm:w-[44%] max-sm:[&_select]:pr-8 max-sm:[&_select]:pl-2.5 max-sm:[&_select]:text-sm"
          aria-label="Sort findings"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value);
            savePreference(sortKey, event.target.value);
            setPage(1);
          }}
        >
          <NativeSelectOption value="changed">Changed</NativeSelectOption>
          <NativeSelectOption value="checked">Checked</NativeSelectOption>
          <NativeSelectOption value="name">Name</NativeSelectOption>
          <NativeSelectOption value="retry">Next retry</NativeSelectOption>
        </NativeSelect>
        <Button
          onClick={() => void snapshot.refetch()}
          variant="outline"
          size="icon"
          className="max-sm:order-first"
          aria-label="Refresh findings"
        >
          <RotateCw />
        </Button>
        <FindingFilters
          counts={snapshot.data?.counts}
          filter={filter}
          onChange={(category) => {
            setFilter(category);
            setPage(1);
          }}
        />
      </div>
      {snapshot.data !== undefined && snapshot.error?.message ? (
        <p role="alert">{snapshot.error?.message}</p>
      ) : null}
      {snapshot.isPending ? <LoadingState label="Loading findings…" /> : null}
      {snapshot.isError && !snapshot.data ? <p role="alert">{snapshot.error.message}</p> : null}
      <div aria-label="Library findings" className="flex min-w-0 flex-col gap-2.5">
        {snapshot.data?.findings.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No findings</EmptyTitle>
              <EmptyDescription>Try a different search or status filter.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : null}
        {[...groups].map(([key, group]) => (
          <FindingGroup key={key} findings={group} maxRetries={snapshot.data?.maxRetries ?? 3} />
        ))}
      </div>
      {snapshot.data ? (
        <p className="text-xs text-muted-foreground">
          {snapshot.data.total} findings · up to {snapshot.data.limit} per page
        </p>
      ) : null}
      <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
    </div>
  );
}
