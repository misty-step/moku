const idle = 10 * 60_000;
const answer = (data: unknown, status = 200) => Response.json(data, { status });

/** Owns the one KataGo container: starts it on demand, waits until its
 * networks are loaded, and lets it sleep after ten quiet minutes. */
export class Engine {
  private starting?: Promise<void>;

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
      await this.ready();
      return await this.port.fetch("http://engine/analyze", {
        method: "POST",
        body: await request.text(),
        signal: AbortSignal.timeout(50_000),
      });
    } catch {
      return answer({ error: "The engine is not answering." }, 503);
    }
  }
}
