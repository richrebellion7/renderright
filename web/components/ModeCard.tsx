'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** Both modes are equally first-class execution environments (Desktop vs Cloud) — neither
 * card is ever disabled or visually demoted. Whether a given environment can carry out a
 * given mode right now is surfaced inside that mode's own flow, not by gatekeeping
 * selection itself (the same pattern GitHub Repository mode already used, before Local
 * Development mode briefly regressed from it). */
export function ModeCard({
  icon: Icon,
  title,
  description,
  selected,
  onSelect,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onSelect();
      }}
      className={cn(
        'cursor-pointer transition-all hover:shadow-md',
        selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
    >
      <CardHeader className="items-center pb-2 text-center">
        <Icon className="h-8 w-8 text-primary" />
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-center text-sm text-muted-foreground">{description}</p>
      </CardContent>
    </Card>
  );
}
