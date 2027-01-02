// A stand-in for the Gemini API, as strict as its documentation says. Nothing in these tests reaches the real one.
// https://aistudio.google.com/docs/decisions-api
export const GEMINI_KEY = 'made-up-gemini-key';

export interface DecisionRequest {
  model: string;
  input: string;
  questions: Record<
    string,
    { type: string; instructions: string; criteria?: Record<string, string> }
  >;
}

type Reply = (body: DecisionRequest) => unknown;

export function fakeGemini() {
  const gemini = {
    /** Every request that came in, oldest first. */
    requests: [] as DecisionRequest[],
    /** What it answers: a `Response`, or the JSON of a successful one. */
    reply: likely({}) as Reply,

    matches: (request: Request) =>
      new URL(request.url).hostname === 'generativelanguage.googleapis.com',

    async outbound(request: Request): Promise<Response> {
      const text = await request.text();
      if (request.url !== 'https://generativelanguage.googleapis.com/v1beta/decisions')
        return new Response(null, { status: 404 });
      if (request.headers.get('x-goog-api-key') !== GEMINI_KEY)
        return refusal(400, 'API key not valid.');
      const body = JSON.parse(text) as DecisionRequest;
      gemini.requests.push(body);
      const problem = problemWith(body);
      if (request.method !== 'POST' || problem) return refusal(400, problem ?? 'Use POST.');
      const answer = await gemini.reply(body);
      return answer instanceof Response ? answer : Response.json(answer);
    },
  };
  return gemini;
}

/** As the real one, it repeats what it was asked. */
export const refusal = (status: number, message: string, code = 'invalid_argument') =>
  Response.json({ error: { code, message } }, { status });

function problemWith({ model, input, questions }: DecisionRequest): string | undefined {
  if (model !== 'gemini-decision-2') return `No model ${model}`;
  if (typeof input !== 'string' || input === '') return "Input can't be empty";
  const entries = Object.entries(questions);
  if (entries.length < 1 || entries.length > 1000) return '1 to 1,000 questions';
  for (const [key, { type, instructions, criteria }] of entries) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) return `Question key ${key}`;
    if (!instructions) return 'Instructions are required';
    if (type === 'noul') continue;
    const options = Object.keys(criteria ?? {});
    if (type !== 'choice') return `Question type ${type}`;
    if (options.length < 2 || options.length > 255) return '2 to 255 options';
    if (options.some((option) => !/^[!-~](?:[ -~]{0,126}[!-~])?$/.test(option)))
      return 'Option key';
  }
  return undefined;
}

/**
 * Answers every question: for a choice, the given probabilities by option and nearly nothing for the others; for a
 * yes/no question, the probability whose name its instructions contain.
 */
export const likely =
  (probabilities: Record<string, number>): Reply =>
  ({ questions }) => ({
    answers: Object.fromEntries(
      Object.entries(questions).map(([key, { type, instructions, criteria }]) => {
        if (type === 'noul') {
          const named = Object.entries(probabilities).find(([name]) => instructions.includes(name));
          const noul = named?.[1] ?? 0.004;
          return [key, { type, noul, confidence: Math.max(noul, 1 - noul) }];
        }
        const all = Object.fromEntries(
          Object.keys(criteria ?? {}).map((option) => [option, probabilities[option] ?? 0.001]),
        );
        const [choice, confidence] = Object.entries(all).toSorted((a, b) => b[1] - a[1])[0] ?? [];
        return [key, { type, choice, probabilities: all, confidence }];
      }),
    ),
    usage: { total_input_tokens: 324, total_output_tokens: 0, total_tokens: 324 },
  });
