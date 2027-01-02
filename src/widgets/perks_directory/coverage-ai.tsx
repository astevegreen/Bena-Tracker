// Coverage Check's optional second way to sort the rules: on request, by how closely an AI finds each one fits what
// happened. The plain search stays what shows first and what shows without an answer.
import { useState } from 'react';
import { useAiQuestion, useAiStatus } from '../../data/ai.ts';
import type { CoverageAnswer, CoverageQuestion } from '../../shared/api/index.ts';
import type { ProtectionRule } from '../../shared/domain/index.ts';
import { Button } from '../../ui/index.ts';
import type { CoverageViewProps } from './coverage-view.tsx';
import { rankRules, type RankedRule } from './coverage.ts';

/** The Worker waits four seconds for Google; the rest is for signing in and the way there. */
const CUTOFF_MS = 8000;
/** Each rule is judged by itself. Below this it is most likely about something else. */
const MIN_PROBABILITY = 0.3;

const questionOf = (phrase: string, rules: readonly ProtectionRule[]): CoverageQuestion => ({
  scenario: phrase,
  ruleIds: rules.map((rule) => rule.id),
});

const isSame = (a: CoverageQuestion, b: CoverageQuestion) =>
  a.scenario === b.scenario && a.ruleIds.join('\n') === b.ruleIds.join('\n');

/** The rules that may fit, best first, and only those that were asked about. */
export const likelyRules = ({ rules }: CoverageAnswer, asked: readonly string[]): RankedRule[] =>
  rules
    .filter(({ ruleId, probability }) => asked.includes(ruleId) && probability >= MIN_PROBABILITY)
    .map(({ ruleId, probability }) => ({ ruleId, score: probability }))
    .toSorted((a, b) => b.score - a.score);

/** What `CoverageView` needs for it; nothing where there is no AI. */
export function useCoverageAi(): Pick<CoverageViewProps, 'rank' | 'tools'> {
  const { enabled } = useAiStatus();
  const { asked, ask } = useAiQuestion<CoverageQuestion, CoverageAnswer>(
    (ai, question) => ai.matchCoverage(question),
    CUTOFF_MS,
  );
  /** Back to the plain search, with the answer kept. */
  const [plain, setPlain] = useState(false);
  if (!enabled) return {};

  /** What became of exactly this question: another phrase or card is another one. */
  const about = (question: CoverageQuestion) =>
    asked && isSame(asked.question, question) ? asked : null;

  return {
    rank: (phrase, rules) => {
      const question = questionOf(phrase, rules);
      const current = about(question);
      const likely =
        current?.status === 'answered' && !plain
          ? likelyRules(current.answer, question.ruleIds)
          : [];
      return likely.length > 0 ? likely : rankRules(phrase, rules);
    },
    tools: (phrase, rules) => {
      const question = questionOf(phrase, rules);
      const current = about(question);
      const answered = current?.status === 'answered';
      const found = answered && likelyRules(current.answer, question.ruleIds).length > 0;
      const idle = current?.status === 'asking' || (answered && !found);

      let label = 'Ask AI which rules may fit';
      if (current?.status === 'asking') label = 'Asking AI…';
      else if (found) label = plain ? 'Show the AI’s order' : 'Show the plain search';

      let note = '';
      if (current?.status === 'failed') note = `${current.reason} This is the plain search.`;
      else if (answered && !found) {
        note = 'AI found no rule about this. This is the plain search.';
      } else if (found && !plain) {
        note =
          'Sorted by AI, by how closely each rule fits these words. Rules it finds unlikely are left out. It can be wrong, and it doesn’t say what is covered.';
      }

      return (
        <div className="grid justify-items-start gap-2">
          <p className="text-sm text-ink-muted">
            “Ask AI” sends these words to Google. Leave out anything private.
          </p>
          {phrase && rules.length > 0 ? (
            <Button
              size="sm"
              // Not `disabled`, which would drop the focus.
              aria-disabled={idle || undefined}
              className={idle ? 'opacity-50' : undefined}
              onClick={() => {
                if (idle) return;
                if (found) {
                  setPlain(!plain);
                  return;
                }
                setPlain(false);
                ask(question);
              }}
            >
              {label}
            </Button>
          ) : null}
          {/* Always there, or a screen reader may not hear it. Empty, it takes no room. */}
          <p role="status" className="text-sm empty:-mt-2">
            {note}
          </p>
        </div>
      );
    },
  };
}
