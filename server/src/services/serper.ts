const SERPER_SEARCH_URL = 'https://google.serper.dev/search';

export type SerperOrganicResult = {
  title?: string;
  link?: string;
  snippet?: string;
  date?: string;
  position?: number;
};

export type SerperSearchResponse = {
  searchParameters?: { q?: string };
  organic?: SerperOrganicResult[];
  answerBox?: {
    title?: string;
    answer?: string;
    snippet?: string;
    link?: string;
  };
  knowledgeGraph?: {
    title?: string;
    description?: string;
    descriptionLink?: string;
    website?: string;
  };
};

export type WebSearchResult = {
  query: string;
  organic: SerperOrganicResult[];
  answerBox: SerperSearchResponse['answerBox'] | null;
  knowledgeGraph: SerperSearchResponse['knowledgeGraph'] | null;
};

export async function searchWeb(
  apiKey: string,
  query: string,
  num: number,
): Promise<WebSearchResult> {
  const res = await fetch(SERPER_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({
      q: query,
      num,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Serper returned invalid JSON (${res.status})`);
  }

  if (!res.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof (payload as { message: unknown }).message === 'string'
        ? (payload as { message: string }).message
        : res.statusText || 'Serper search failed';
    throw new Error(message);
  }

  const data = payload as SerperSearchResponse;
  return {
    query,
    organic: data.organic ?? [],
    answerBox: data.answerBox ?? null,
    knowledgeGraph: data.knowledgeGraph ?? null,
  };
}
