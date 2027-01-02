// A second opinion on a phrase that the local matcher doesn't know, from somewhere that takes a moment, such as an
// online model. Adding one is adding `src/which-card/interpreters/<id>.ts`: nothing else changes. The local answer
// is on screen before it is asked, stays usable while it thinks, and stays if it fails or says nothing.
import type { HouseholdService } from '../data/service.ts';
import type { RegistryItem } from '../registry/collect.ts';
import type { CategoryId, SpendCategory } from '../shared/domain/index.ts';

export interface InterpretRequest {
  /** What was typed, without its amount. Never empty. */
  phrase: string;
  /** The categories it may answer with. */
  categories: readonly SpendCategory[];
  /** The Worker, for an interpreter that asks it. */
  service: HouseholdService;
  /** Aborted when the phrase changes. */
  signal: AbortSignal;
}

export interface Interpretation {
  /** Most likely first. */
  categoryIds: CategoryId[];
  /** From 0 to 1. A likely one is saved, so the next lookup of the phrase needs no network. */
  probability: number;
}

/** The default export of `src/which-card/interpreters/<id>.ts`. The first answer, by `order`, is used. */
export interface Interpreter extends RegistryItem {
  /**
   * `null`: no answer, as when it isn't set up. A `ServiceError` of `limit_reached` is told to the person, so throw it
   * once and not for every phrase. Any other error is only logged.
   */
  interpret(request: InterpretRequest): Promise<Interpretation | null>;
}

export const defineInterpreter = (interpreter: Interpreter): Interpreter => interpreter;
