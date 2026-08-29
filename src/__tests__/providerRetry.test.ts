import { createAnthropicProvider } from '../llm/anthropicProvider';
import { createOpenAiProvider } from '../llm/openaiProvider';

const reviewArgs = {
  path: 'contracts/token/src/lib.rs',
  diffText: '+ pub fn transfer() {}',
  fullContent: 'pub fn transfer() {}',
  checklist: 'Check authorization.',
};

function response(status: number, body: object | string): Response {
  const content = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(content, {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

it('retries an OpenAI 429 and parses the successful response', async () => {
  const fetchMock = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(response(429, 'rate limited'))
    .mockResolvedValueOnce(
      response(200, {
        choices: [{ message: { content: '{"summary":"ok","findings":[]}' } }],
      }),
    );
  const provider = createOpenAiProvider({ apiKey: 'test', maxRetries: 1, baseDelayMs: 0 });

  await expect(provider.review(reviewArgs)).resolves.toEqual({ summary: 'ok', findings: [] });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('does not retry a permanent Anthropic 400 response', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(response(400, 'bad request'));
  const provider = createAnthropicProvider({ apiKey: 'test', baseDelayMs: 0 });

  await expect(provider.review(reviewArgs)).rejects.toThrow(
    'Anthropic API error 400 for contracts/token/src/lib.rs: bad request',
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('retries an Anthropic 500 and parses the successful response', async () => {
  const fetchMock = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(response(500, 'temporary failure'))
    .mockResolvedValueOnce(
      response(200, {
        content: [{ type: 'text', text: '{"summary":"recovered","findings":[]}' }],
      }),
    );
  const provider = createAnthropicProvider({ apiKey: 'test', maxRetries: 1, baseDelayMs: 0 });

  await expect(provider.review(reviewArgs)).resolves.toEqual({
    summary: 'recovered',
    findings: [],
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('throws the final provider error after exhausting retries', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(response(503, 'still unavailable'));
  const provider = createOpenAiProvider({ apiKey: 'test', maxRetries: 2, baseDelayMs: 0 });

  await expect(provider.review(reviewArgs)).rejects.toThrow(
    'OpenAI API error 503 for contracts/token/src/lib.rs: still unavailable',
  );
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
