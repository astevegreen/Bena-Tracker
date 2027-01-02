// What a document holds, as docs/firestore-layout.md says: no id inside, and nothing that is `null` or `undefined`.
// Reading is defensive where the rules can't look: in the maps of a card, in the phrases and in the preferences.
import { deleteField, type DocumentData } from 'firebase/firestore';
import {
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_PUSH_PREFERENCES,
  type CardInstance,
  type HouseholdSettings,
  type LearnedAlias,
  type LedgerEvent,
  type MemberPreferences,
  type SignupBonus,
  type SpendCounter,
} from '../../shared/domain/index.ts';

/** A copy that shares nothing with the original and has no `undefined` keys, which the SDK refuses. */
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function toStored(item: object): DocumentData {
  const { id: _, ...rest } = copy(item) as DocumentData;
  return rest;
}

export function eventToStored(event: LedgerEvent): DocumentData {
  const { eventId: _, ...rest } = copy(event) as DocumentData;
  return rest;
}

/** What a patch writes, by key. `null` clears. The id is the document's name and never changes. */
export const patchEntries = (patch: object): [string, unknown][] =>
  Object.entries(patch).flatMap(([key, value]): [string, unknown][] =>
    key === 'id' || value === undefined
      ? []
      : [[key, value === null ? deleteField() : copy(value)]],
  );

export type Decode<T> = (id: string, data: DocumentData) => T;

/** For the collections whose every field the rules check. */
export const readItem = <T extends { id: string }>(id: string, data: DocumentData): T =>
  ({ ...data, id }) as unknown as T;

export const readEvent: Decode<LedgerEvent> = (eventId, data) =>
  ({ ...data, eventId }) as unknown as LedgerEvent;

export const readSettings: Decode<HouseholdSettings> = readItem;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readCounter(value: unknown): SpendCounter | undefined {
  if (!isRecord(value) || !Number.isInteger(value.cents)) return undefined;
  const { cents, asOf, setAt } = value;
  return {
    cents: cents as number,
    ...(typeof asOf === 'string' && typeof setAt === 'string' && { asOf, setAt }),
  };
}

/**
 * Complete or absent. For a moment there can be half of one on this device: a purchase that was added to a bonus which
 * another device removed, until the server refuses it.
 */
function readSignupBonus(value: unknown): SignupBonus | undefined {
  if (!isRecord(value)) return undefined;
  const spend = readCounter(value.spend);
  const complete =
    spend &&
    typeof value.targetCents === 'number' &&
    typeof value.deadline === 'string' &&
    typeof value.completed === 'boolean';
  return complete ? ({ ...value, spend } as SignupBonus) : undefined;
}

export const readCard: Decode<CardInstance> = (id, data) => {
  const { signupBonus, spendByPeriod, ...rest } = data;
  const bonus = readSignupBonus(signupBonus);
  const counters =
    isRecord(spendByPeriod) &&
    Object.entries(spendByPeriod).flatMap(([key, value]): [string, SpendCounter][] => {
      const counter = readCounter(value);
      return counter ? [[key, counter]] : [];
    });
  return {
    ...rest,
    id,
    ...(bonus && { signupBonus: bonus }),
    ...(counters && { spendByPeriod: Object.fromEntries(counters) }),
  } as CardInstance;
};

/** An absent field means the default, also in a document that is there. */
export const readPreferences: Decode<MemberPreferences> = (id, data) => ({
  ...data,
  id,
  calendar: { ...DEFAULT_CALENDAR_PREFERENCES, ...(data.calendar as object | undefined) },
  push: { ...DEFAULT_PUSH_PREFERENCES, ...(data.push as object | undefined) },
});

type AliasSource = LearnedAlias['source'];

/** The phrases of one source. Half an entry is skipped. */
export function readAliasMap(data: DocumentData | undefined, source: AliasSource): LearnedAlias[] {
  const map: unknown = data?.[source];
  if (!isRecord(map)) return [];
  return Object.entries(map).flatMap(([id, entry]): LearnedAlias[] => {
    if (!isRecord(entry)) return [];
    const { categoryIds, lastUsedOn } = entry;
    return Array.isArray(categoryIds) && typeof lastUsedOn === 'string'
      ? [{ id, categoryIds: categoryIds as string[], source, lastUsedOn }]
      : [];
  });
}

/** Every phrase once: a member's correction wins over a model's answer. */
export function readAliases(data: DocumentData | undefined): LearnedAlias[] {
  const member = readAliasMap(data, 'member');
  const corrected = new Set(member.map((alias) => alias.id));
  return [...member, ...readAliasMap(data, 'ai').filter((alias) => !corrected.has(alias.id))];
}
