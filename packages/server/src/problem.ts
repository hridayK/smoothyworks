import type { ApiProblem } from "@planner/schema";

/** A failure the caller can understand. It becomes the HTTP response. */
export class Problem extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409;
  readonly body: ApiProblem;
  constructor(status: 400 | 401 | 403 | 404 | 409, body: ApiProblem) {
    super(body.message);
    this.status = status;
    this.body = body;
  }
}

export const notFound = (what: string) =>
  new Problem(404, {
    code: "not-found",
    message: `This ${what} was not found.`,
  });

export const conflict = (message: string) =>
  new Problem(409, { code: "conflict", message });

export const forbidden = (message: string) =>
  new Problem(403, { code: "forbidden", message });
