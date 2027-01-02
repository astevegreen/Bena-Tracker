import type { Catalog, CategoryId } from '../../shared/domain/index.ts';
import { ChipButton, ChipRow } from '../../ui/index.ts';
import { categoryName } from '../facts.ts';

export function CategoryChips({
  label,
  ids,
  catalog,
  pressed,
  scroll = false,
  onPick,
}: {
  label: string;
  ids: readonly CategoryId[];
  catalog: Catalog;
  pressed?: CategoryId | null;
  scroll?: boolean;
  onPick: (id: CategoryId) => void;
}) {
  return (
    <ChipRow label={label} scroll={scroll}>
      {ids.map((id) => (
        <ChipButton key={id} pressed={pressed === id} onClick={() => onPick(id)}>
          {categoryName(catalog, id)}
        </ChipButton>
      ))}
    </ChipRow>
  );
}
