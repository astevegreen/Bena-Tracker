import { useState } from 'react';
import { useSettings } from '../../data/hooks.ts';
import { defineWidget } from '../types.ts';
import { OfficialLists } from './official-lists.tsx';
import { SpotList } from './spot-list.tsx';

function DiningDirectory() {
  const settings = useSettings();
  // The household's area until someone types. Never saved.
  const [typed, setTyped] = useState<string | null>(null);
  const city = typed ?? settings.value?.homeArea ?? '';
  return (
    <div className="grid content-start items-start gap-4 lg:grid-cols-2">
      <OfficialLists city={city} onCity={setTyped} />
      <SpotList city={city} />
    </div>
  );
}

export default defineWidget({
  id: 'dining_directory',
  order: 80,
  title: 'Dining',
  wide: true,
  Component: DiningDirectory,
});
