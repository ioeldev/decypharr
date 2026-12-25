import { Search } from 'lucide-react';
import { Input } from '@/shared/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/shared/components/ui/native-select';
import { brokenEntryLabel, failureLabel, isLibraryEntry } from '../../../repair-presentation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Empty, EmptyHeader, EmptyTitle } from '@/shared/components/ui/empty';
import LoadingState from '@/shared/components/loading-state';
import Pagination from '@/shared/components/pagination';
import { stringValue } from '@/shared/api/json-response';
import { brokenEntriesQuery } from '../../../repair.queries';
import BrokenEntry from './broken-entry';
import FixBrokenEntries from './fix-broken-entries';

export default function BrokenEntries() {
  const entries = useQuery(brokenEntriesQuery());
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('all');
  const [page, setPage] = useState(1);

  if (entries.isPending) return <LoadingState label="Loading broken entries…" />;
  if (entries.isError && !entries.data) return <p role="alert">{entries.error.message}</p>;

  const term = search.trim().toLowerCase();
  const isFiltered = Boolean(term) || source !== 'all';
  const matching = entries.data.filter((entry) => {
    if (source !== 'all' && isLibraryEntry(entry) !== (source === 'library')) return false;
    if (!term) return true;

    const fields = [
      brokenEntryLabel(entry),
      stringValue(entry.display_name),
      stringValue(entry.entry_name),
      failureLabel(entry.failure_reason),
    ];
    return fields.some((field) => field.toLowerCase().includes(term));
  });
  const totalPages = Math.max(1, Math.ceil(matching.length / 25));
  const currentPage = Math.min(page, totalPages);
  const visibleEntries = matching.slice((currentPage - 1) * 25, currentPage * 25);

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-semibold">
          {matching.length.toLocaleString()} {matching.length === 1 ? 'entry' : 'entries'}
        </h2>
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="pl-10"
            aria-label="Search broken entries"
            placeholder="Search title, filename or issue"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <NativeSelect
          aria-label="Check source"
          value={source}
          onChange={(event) => {
            setSource(event.target.value);
            setPage(1);
          }}
        >
          <NativeSelectOption value="all">All sources</NativeSelectOption>
          <NativeSelectOption value="library">Library audit</NativeSelectOption>
          <NativeSelectOption value="provider">Provider check</NativeSelectOption>
        </NativeSelect>
        {entries.data.length > 0 && !isFiltered ? <FixBrokenEntries /> : null}
      </div>
      {entries.isError ? (
        <p role="alert">{entries.error.message} Showing the last received data.</p>
      ) : null}
      {matching.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{isFiltered ? 'No matching entries.' : 'No broken entries.'}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-2xl border bg-card">
          {visibleEntries.map((entry) => (
            <BrokenEntry key={stringValue(entry.entry_name)} entry={entry} />
          ))}
        </div>
      )}
      <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
    </section>
  );
}
