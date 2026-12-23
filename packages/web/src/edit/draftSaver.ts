import type { Plan } from "@planner/schema";

export type SaveStatus = "saved" | "saving" | "offline" | "conflict";

type Options = {
  plan: Plan;
  version: number;
  send: (version: number, plan: Plan) => Promise<{ version: number }>;
  /** Tells a refusal apart from a server that cannot be reached. */
  isConflict: (error: unknown) => boolean;
  delay?: number;
  retryDelay?: number;
};

/** The last save of each plan that was left, which may still be under way. */
const leaving = new Map<string, Promise<unknown>>();

/** Saves what is left of a plan while another page opens. */
export function saveOnLeaving(planId: string, saver: DraftSaver) {
  leaving.set(planId, saver.flush());
}

/** Waits for that save, so coming back never shows the draft before it. */
export const leftBehind = (planId: string) => leaving.get(planId);

// server.API.1
/**
 * Saves a draft as it changes, one request at a time. Each save names the
 * version it is based on. After a conflict it stops, so it never overwrites
 * someone else's work.
 */
export class DraftSaver {
  version: number;
  status: SaveStatus = "saved";
  #options: Options;
  #latest: Plan;
  #saved: Plan;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | null = null;
  #listeners = new Set<() => void>();

  constructor(options: Options) {
    this.#options = options;
    this.version = options.version;
    this.#latest = options.plan;
    this.#saved = options.plan;
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  change(plan: Plan) {
    if (plan === this.#latest) return;
    this.#latest = plan;
    if (this.status === "conflict") return;
    this.#show("saving");
    this.#later(this.#options.delay ?? 300);
  }

  /** Saves now. Resolves to true when everything is saved. */
  async flush(): Promise<boolean> {
    clearTimeout(this.#timer);
    this.#running ??= this.#save().finally(() => {
      this.#running = null;
    });
    await this.#running;
    return this.status === "saved";
  }

  async #save() {
    while (this.#latest !== this.#saved && this.status !== "conflict") {
      const plan = this.#latest;
      try {
        ({ version: this.version } = await this.#options.send(
          this.version,
          plan,
        ));
        this.#saved = plan;
      } catch (error) {
        if (this.#options.isConflict(error)) return this.#show("conflict");
        this.#show("offline");
        return this.#later(this.#options.retryDelay ?? 3000);
      }
    }
    if (this.status !== "conflict") this.#show("saved");
  }

  #later(delay: number) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), delay);
  }

  #show(status: SaveStatus) {
    this.status = status;
    for (const listener of this.#listeners) listener();
  }
}
