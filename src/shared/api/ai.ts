// Optional AI calls. Without a key the Worker answers `enabled: false`, and every caller has a path without AI.
import type { CategoryId, PersonalDiningSearch } from '../domain/index.ts';

export const AI_PATHS = {
  /** GET. */
  status: '/api/ai/status',
  /** POST. */
  purchase: '/api/ai/purchase',
  /** POST. */
  coverage: '/api/ai/coverage',
  /** POST. */
  dining: '/api/ai/dining',
} as const;

export interface AiStatus {
  enabled: boolean;
}

/** At this probability or above, an interpretation is saved for next time. */
export const SAVE_ALIAS_PROBABILITY = 0.8;

export interface PurchaseQuestion {
  phrase: string;
}

/** Most likely first. */
export interface PurchaseAnswer {
  categories: { categoryId: CategoryId; probability: number }[];
}

export interface CoverageQuestion {
  scenario: string;
  /** The protection rules to choose from: those of the member's card, or all. */
  ruleIds: string[];
}

/** Most likely first. It ranks rules; it never says whether something is covered. */
export interface CoverageAnswer {
  rules: { ruleId: string; probability: number }[];
}

export type DiningQuestion = PersonalDiningSearch['query'];
export type DiningAnswer = Pick<PersonalDiningSearch, 'results' | 'attributionHtml'>;
