import { useId } from 'react';
import { Switch } from 'radix-ui';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/shared/components/ui/field';

type CheckOptionProps = {
  label: string;
  description: string;
  name: string;
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
};

export default function CheckOption({
  name,
  label,
  description,
  checked,
  onCheckedChange,
}: CheckOptionProps) {
  const id = useId();
  return (
    <Field orientation="horizontal" className="gap-5 py-3.5">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription id={`${id}-description`}>{description}</FieldDescription>
      </FieldContent>
      <Switch.Root
        id={id}
        aria-describedby={`${id}-description`}
        name={name}
        checked={checked}
        onCheckedChange={onCheckedChange}
        className="relative my-auto flex h-6 w-11 shrink-0 items-center rounded-full bg-input p-[3px] transition-colors after:absolute after:-inset-y-2 after:inset-x-0 focus-visible:ring-4 focus-visible:ring-ring/25 data-[state=checked]:bg-primary"
      >
        <Switch.Thumb className="size-[18px] rounded-full bg-card shadow-sm transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:bg-primary-foreground" />
      </Switch.Root>
    </Field>
  );
}
