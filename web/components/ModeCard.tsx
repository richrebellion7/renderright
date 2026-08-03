'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function ModeCard({
  icon: Icon,
  title,
  description,
  selected,
  onSelect,
  disabled,
  disabledReason,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
  /** When set, the card can't be selected — used for Local Development mode on
   * deployments with no graphical desktop session to open a native folder dialog on. */
  disabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <Card
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={disabled ? undefined : onSelect}
      onKeyDown={(event) => {
        if (!disabled && (event.key === 'Enter' || event.key === ' ')) onSelect();
      }}
      className={cn(
        'transition-all',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:shadow-md',
        selected && !disabled && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
    >
      <CardHeader className="items-center pb-2 text-center">
        <Icon className="h-8 w-8 text-primary" />
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-center text-sm text-muted-foreground">{description}</p>
        {disabled && disabledReason && (
          <p className="mt-2 text-center text-xs text-warning">{disabledReason}</p>
        )}
      </CardContent>
    </Card>
  );
}
