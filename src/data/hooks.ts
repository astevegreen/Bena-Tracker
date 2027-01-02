// How components read the household. Each returns a `Live` value: handle `loading` (usually a `Skeleton`) and
// `error`. Anything without a hook here: `useLive(useRepository().vouchers)`.
import { useEffect, useState } from 'react';
import type {
  CardInstance,
  Catalog,
  HouseholdSettings,
  IsoDate,
  Member,
  MemberPreferences,
} from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { dateInZone } from '../shared/periods/dates.ts';
import { watchBenefitStates } from './benefit-states.ts';
import { useLive, type Live } from './live.ts';
import type { HouseholdRepository } from './repository.ts';
import type { HouseholdService } from './service.ts';
import { useSessionValue } from './session-context.tsx';
import type { Watchable } from './watchable.ts';

export const useRepository = (): HouseholdRepository => useSessionValue().session.repository;
export const useService = (): HouseholdService => useSessionValue().session.service;
export const useCatalog = (): Catalog => useSessionValue().catalog;

export const useSettings = (): Live<HouseholdSettings> => useLive(useRepository().settings);
export const useMembers = (): Live<readonly Member[]> => useLive(useRepository().members);
export const useCards = (): Live<readonly CardInstance[]> => useLive(useRepository().cards);
export const usePreferences = (): Live<MemberPreferences> => useLive(useRepository().preferences);

const CLOCK_CHECK_MS = 30_000;

/** Today in the household's timezone. Changes at midnight there, and when a phone wakes up on another day. */
export function useToday(): Live<IsoDate> {
  const settings = useSettings();
  const timezone = settings.value?.timezone;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const check = () => {
      setNow(Date.now());
    };
    const timer = setInterval(check, CLOCK_CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  if (settings.status !== 'ready') return settings;
  return { status: 'ready', value: dateInZone(new Date(now), timezone ?? settings.value.timezone) };
}

const NEVER: Watchable<never> = { watch: () => () => undefined };

/** What is left of every benefit: one entry per benefit, card and, where it is per person, member. */
export function useBenefitStates(): Live<readonly BenefitState[]> {
  const repository = useRepository();
  const catalog = useCatalog();
  const today = useToday();
  const states = useLive<readonly BenefitState[]>(
    today.status === 'ready' ? watchBenefitStates(repository, catalog, today.value) : NEVER,
  );
  return today.status === 'error' ? today : states;
}
