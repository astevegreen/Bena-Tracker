import { cx } from './cx.ts';

export interface SkeletonProps {
  lines?: number;
}

export function Skeleton({ lines = 3 }: SkeletonProps) {
  return (
    <div>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="grid animate-pulse gap-2 motion-reduce:animate-none">
        {Array.from({ length: lines }, (_, line) => (
          <div
            key={line}
            className={cx(
              'h-4 rounded bg-sunken',
              lines > 1 && line === lines - 1 ? 'w-2/3' : 'w-full',
            )}
          />
        ))}
      </div>
    </div>
  );
}
