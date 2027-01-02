import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import {
  Button,
  Card,
  Chip,
  ChipButton,
  ChipRow,
  EmptyState,
  IconButton,
  Money,
  Progress,
  Skeleton,
} from '../../src/ui/index.ts';
import { PlusIcon } from '../../src/ui/icons/plus.tsx';

describe('the kit', () => {
  test('buttons do not submit by accident, and icon buttons are named', () => {
    render(
      <>
        <Button>Save</Button>
        <IconButton label="Add">
          <PlusIcon />
        </IconButton>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('button');
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  test('chips say whether they are pressed, inside a named group', () => {
    render(
      <ChipRow label="Filter">
        <ChipButton pressed>All</ChipButton>
        <Chip tone="notice">Soon</Chip>
      </ChipRow>,
    );
    expect(screen.getByRole('group', { name: 'Filter' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'All', pressed: true })).toBeDefined();
  });

  test('progress is clamped to its range', () => {
    render(<Progress value={150} max={100} label="Used" />);
    const bar = screen.getByRole('progressbar', { name: 'Used' });
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
  });

  test('a card is a region named by its title', () => {
    render(
      <Card title="Credits" action={<Button>Add</Button>}>
        <Money cents={4250} />
        <EmptyState title="Nothing logged" />
        <Skeleton lines={2} />
      </Card>,
    );
    expect(screen.getByRole('region', { name: 'Credits' }).textContent).toContain('$42.50');
    expect(screen.getByText('Loading')).toBeDefined();
  });
});
