const idle = 10 * 60_000;
const answer = (data: unknown, status = 200) => Response.json(data, { status });

/** Owns the one KataGo container: starts it on demand, waits until its
 * networks are loaded, and lets it sleep after ten quiet minutes. */
export class Engine {
  private starting?: Promise<void>;
  // Recent answers by query. Asking again about the same position returns the
  // same reading, so Ask Moku and the coach quote one set of numbers.
  private answers = new Map<string, string>();
  // Two askers at once share one search, so they also share its answer.
  private searching = new Map<string, Promise<Response>>();

  constructor(private state: DurableObjectState) {
    const container = state.container;
    if (container?.running)
      void state.blockConcurrencyWhile(() =>
        container.setInactivityTimeout(idle),
      );
  }

  private get port() {
    return this.state.container!.getTcpPort(8080);
  }

  private async healthy() {
    try {
      const response = await this.port.fetch("http://engine/health", {
        signal: AbortSignal.timeout(1000),
      });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  }

  private async boot() {
    const container = this.state.container!;
    if (!container.running) {
      container.start({
        image: container.images.katago,
        instance: { vcpu: 4, memoryMib: 4096, diskMb: 4000 },
        enableInternet: false,
      });
    }
    await container.setInactivityTimeout(idle);
    for (let attempt = 0; attempt < 240; attempt++) {
      if (await this.healthy()) return;
      await scheduler.wait(250);
    }
    throw new Error("The engine did not start.");
  }

  private ready() {
    this.starting ??= this.boot().finally(() => (this.starting = undefined));
    return this.starting;
  }

  /** The reading of a position outlives the sleeping container, so reviewing
   * it tomorrow names the same move. */
  private async search(query: string) {
    const lasting = query.includes('"includeOwnership":true');
    const key = lasting
      ? "read:" +
        btoa(
          String.fromCharCode(
            ...new Uint8Array(
              await crypto.subtle.digest(
                "SHA-256",
                new TextEncoder().encode(query),
              ),
            ),
          ),
        )
      : "";
    let text = lasting ? await this.state.storage.get<string>(key) : undefined;
    if (!text) {
      await this.ready();
      const response = await this.port.fetch("http://engine/analyze", {
        method: "POST",
        body: query,
        signal: AbortSignal.timeout(50_000),
      });
      if (!response.ok) return response;
      text = await response.text();
      if (lasting) await this.state.storage.put(key, text);
    }
    this.answers.set(query, text);
    if (this.answers.size > 64)
      this.answers.delete(this.answers.keys().next().value!);
    return new Response(text);
  }

  /** POST /wake begins starting the engine without waiting for it.
   * POST /analyze waits until it is ready, then passes one query to KataGo. */
  async fetch(request: Request) {
    if (new URL(request.url).pathname === "/wake") {
      if (this.state.container!.running && (await this.healthy()))
        return answer({ ready: true });
      this.state.waitUntil(this.ready().catch(() => {}));
      return answer({ ready: false });
    }
    try {
      const query = await request.text();
      const known = this.answers.get(query);
      if (known) return new Response(known);
      let search = this.searching.get(query);
      if (!search) {
        search = this.search(query).finally(() => this.searching.delete(query));
        this.searching.set(query, search);
      }
      return (await search).clone();
    } catch {
      return answer({ error: "The engine is not answering." }, 503);
    }
  }
}
