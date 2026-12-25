import { useState } from 'react';
import { ScanLine } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/shared/components/ui/sheet';
import HealthCheckForm from './health-check-form';

export default function RunControls() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <Button size="lg" aria-label="Run a health check" className="max-sm:px-3">
          <ScanLine data-icon="inline-start" />
          <span className="hidden sm:inline">Run a health check</span>
          <span className="sm:hidden">Check</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <SheetHeader className="gap-2 border-b p-6">
          <SheetTitle className="text-xl font-semibold tracking-tight">
            Run a health check
          </SheetTitle>
          <SheetDescription>Choose what to check and how to respond to failures.</SheetDescription>
        </SheetHeader>
        <HealthCheckForm onStarted={() => setIsOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
