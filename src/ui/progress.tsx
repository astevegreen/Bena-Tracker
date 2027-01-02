export interface ProgressProps {
  value: number;
  max: number;
  /** The bar's accessible name. */
  label: string;
}

export function Progress({ value, max, label }: ProgressProps) {
  const top = Math.max(max, 0);
  const now = Math.min(Math.max(value, 0), top);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={top}
      aria-valuenow={now}
      className="h-1.5 w-full overflow-hidden rounded-full bg-sunken"
    >
      {/* Drawn with a border, not a background, so forced-colours mode keeps the fill. */}
      <div
        className="border-t-[6px] border-accent"
        style={{ width: `${top === 0 ? 0 : (now / top) * 100}%` }}
      />
    </div>
  );
}
