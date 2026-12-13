export interface FetchRoute {
  test: (url: string) => boolean;
  status?: number;
  body: unknown;
}

export interface RecordedCall {
  url: string;
  marketplace: string | null;
}

export function mockFetch(routes: FetchRoute[]): {
  fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({
      url,
      marketplace: new Headers(init?.headers).get("X-EBAY-C-MARKETPLACE-ID"),
    });
    const route = routes.find((candidate) => candidate.test(url));
    const status = route?.status ?? (route ? 200 : 404);
    const body = route ? route.body : { error: "no route" };
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchImpl, calls };
}
