import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/components/ui/collapsible';

type RepairListRowProps = {
  label: string;
  title: ReactNode;
  description?: ReactNode;
  status: ReactNode;
  actions?: ReactNode;
  selection?: ReactNode;
  feedback?: ReactNode;
  children: ReactNode;
};

export default function RepairListRow({
  label,
  title,
  description,
  status,
  actions,
  selection,
  feedback,
  children,
}: RepairListRowProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded} asChild>
      <article className="@container min-w-0 border-b transition-colors last:border-b-0 hover:bg-muted/25 data-[state=open]:bg-muted/30">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 @2xl:flex-nowrap @2xl:gap-4 @2xl:px-5">
          <div className="flex min-w-0 flex-1 basis-full items-center gap-3 @2xl:basis-0">
            {selection}
            <div className="grid min-w-0 flex-1 items-center gap-1 @2xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @2xl:gap-4">
              <div className="min-w-0 text-sm font-medium">{title}</div>
              {description ? (
                <div className="line-clamp-2 text-[13px] break-words text-muted-foreground">
                  {description}
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 @2xl:w-36 @2xl:justify-end">{status}</div>
          <div className="flex shrink-0 items-center gap-1">
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Details for ${label}`}
                className="group/expand w-20"
              >
                {isExpanded ? 'Close' : 'Details'}
                <ChevronDown
                  data-icon="inline-end"
                  className="transition-transform group-data-[state=open]/expand:rotate-180"
                />
              </Button>
            </CollapsibleTrigger>
            {actions}
          </div>
        </div>
        <CollapsibleContent>
          {isExpanded ? (
            <div className="flex min-w-0 flex-col gap-3 border-t border-dashed px-4 py-4 text-sm">
              {children}
            </div>
          ) : null}
        </CollapsibleContent>
        {feedback}
      </article>
    </Collapsible>
  );
}
