// A stand-in for the Gemini API, as strict as its documentation says. Nothing in these tests reaches the real one.
// https://aistudio.google.com/docs/decisions-api and https://aistudio.google.com/api-reference/interactions-api
export const GEMINI_KEY = 'made-up-gemini-key';
export const SEARCH_KEY = 'made-up-billed-key';

export interface DecisionRequest {
  model: string;
  input: string;
  questions: Record<
    string,
    { type: string; instructions: string; criteria?: Record<string, string> }
  >;
}

export interface SearchRequest {
  model: string;
  input: string;
  system_instruction: string;
  tools: unknown;
  response_format: unknown;
  generation_config: { max_output_tokens: number };
  store: boolean;
}

type Reply<T> = (body: T) => unknown;

export function fakeGemini() {
  const gemini = {
    /** Every decision that was asked for, oldest first. */
    requests: [] as DecisionRequest[],
    /** What it answers: a `Response`, or the JSON of a successful one. */
    reply: likely({}) as Reply<DecisionRequest>,
    /** The same for questions with a search. */
    searches: [] as SearchRequest[],
    searchReply: (() => grounded([])) as Reply<SearchRequest>,
    /** The key of every request, whatever it asked. */
    keys: [] as (string | null)[],

    matches: (request: Request) =>
      new URL(request.url).hostname === 'generativelanguage.googleapis.com',

    async outbound(request: Request): Promise<Response> {
      const text = await request.text();
      const key = request.headers.get('x-goog-api-key');
      gemini.keys.push(key);
      if (request.url === 'https://generativelanguage.googleapis.com/v1beta/interactions') {
        const question = JSON.parse(text) as SearchRequest;
        gemini.searches.push(question);
        if (key !== SEARCH_KEY) return refusal(429, 'Search is not available on the free tier.');
        if (request.headers.get('api-revision') !== '2026-05-20') return refusal(400, 'Revision');
        const found = await gemini.searchReply(question);
        return found instanceof Response ? found : Response.json(found);
      }
      if (request.url !== 'https://generativelanguage.googleapis.com/v1beta/decisions')
        return new Response(null, { status: 404 });
      if (key !== GEMINI_KEY) return refusal(400, 'API key not valid.');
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
  (probabilities: Record<string, number>): Reply<DecisionRequest> =>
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

export const SUGGESTIONS =
  '<style>.chip{color:#111}</style><div class="chip"><a href="https://www.google.com/search?q=noodles">noodles</a></div>';

/** An answer with a search behind it, as the documentation shows one. `text` is what the model wrote. */
export function grounded(
  restaurants: unknown,
  options: {
    text?: string;
    suggestions?: unknown[];
    sources?: string[];
    queries?: string[];
    /** What Google counted, when that isn't the length of its list. */
    searches?: unknown;
    status?: string;
  } = {},
) {
  const { text = JSON.stringify({ restaurants }), suggestions = [SUGGESTIONS] } = options;
  const { queries = ['noodles springfield'], sources = ['https://noodles.example.com/'] } = options;
  const { searches = queries.length, status = 'completed' } = options;
  return {
    id: 'made-up-interaction',
    status,
    steps: [
      { type: 'thought', signature: 'made-up' },
      { type: 'google_search_call', id: 'search_1', arguments: { queries } },
      {
        type: 'google_search_result',
        call_id: 'search_1',
        result: suggestions.map((html) => ({ search_suggestions: html })),
      },
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text,
            annotations: sources.map((url) => ({ type: 'url_citation', url, title: 'A page' })),
          },
        ],
      },
    ],
    usage: {
      total_output_tokens: 300,
      grounding_tool_count: [{ type: 'google_search', count: searches }],
    },
  };
}
