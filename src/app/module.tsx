import type { ReactNode } from 'react';
import { Button, Card, EmptyState, Skeleton } from '../ui/index.ts';
import { Contain } from './contain.tsx';

/** Stands where content will be. */
export function Placeholder() {
  return (
    <Card>
      <Skeleton />
    </Card>
  );
}

/** One self-registered part of a page. While it loads, and when it fails, a card stands in its place. */
export function Module({
  name,
  title,
  resetKey,
  children,
}: {
  /** What failed, for the console. */
  name: string;
  title: string;
  /** A new one gives a module that failed another chance. */
  resetKey?: string;
  children: ReactNode;
}) {
  return (
    <Contain
      name={name}
      resetKey={resetKey}
      loading={<Placeholder />}
      failed={(retry) => (
        <Card>
          <EmptyState
            title={`${title} can’t be shown`}
            action={<Button onClick={retry}>Try again</Button>}
          >
            The rest of the app still works.
          </EmptyState>
        </Card>
      )}
    >
      {children}
    </Contain>
  );
}
