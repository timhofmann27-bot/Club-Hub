import { penaltyDetail, type PenaltyTextSource } from '../lib/penaltyCatalog.ts';
import { cn } from '../lib/utils';

/** „SACHSTRAFE Kuchen“ bzw. „GELDSTRAFE 10,00 €“ – nichts, wenn der Eintrag keine Strafe hat. */
export default function PenaltyDetail({
  entry,
  className,
}: {
  entry: Pick<PenaltyTextSource, 'in_kind_penalty' | 'amount_cents'>;
  className?: string;
}) {
  const detail = penaltyDetail(entry);
  if (!detail) return null;
  return (
    <p className={cn('text-sm text-text', className)}>
      <span className="bc-label bc-label--plain mr-1.5">{detail.label}</span>
      <span className={detail.label === 'Geldstrafe' ? 'font-semibold tabular-nums' : undefined}>{detail.value}</span>
    </p>
  );
}
