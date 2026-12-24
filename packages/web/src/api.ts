import type {
  AgentToken,
  ApiProblem,
  ApprovalAnswer,
  AuditEvent,
  GlossaryTerm,
  NewTerm,
  Person,
  Plan,
  PlanFile,
  PlanTrace,
  PlanView,
  ProjectSummary,
  RepositoryView,
  RevisionView,
  Target,
  TermSuggestion,
} from "@planner/schema";

export class ApiError extends Error {
  readonly problem: ApiProblem;
  constructor(problem: ApiProblem) {
    super(problem.message);
    this.problem = problem;
  }
}

async function send<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    ...(body !== undefined && {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  });
  const answer = await response.json().catch(() => null);
  if (response.ok) return answer;
  throw new ApiError(
    answer ?? { code: "failed", message: "The server did not answer." },
  );
}

export const isSignedOut = (error: unknown) =>
  error instanceof ApiError && error.problem.code === "signed-out";

/** Words for a person, whatever went wrong. */
export function messageOf(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "The server cannot be reached. Check that it is still running.";
  }
  const [first] = error.problem.errors ?? [];
  return first?.path ? `${first.path}: ${first.message}` : error.message;
}

type Created = { id: string };

// server.API.1
export const api = {
  signIn: (token: string) => send("POST", "/sign-in", { token }),
  person: () => send<Person>("GET", "/person"),
  tokens: () => send<AgentToken[]>("GET", "/tokens"),
  createToken: (name: string) =>
    send<{ token: string }>("POST", "/tokens", { name }),
  revokeToken: (id: string) => send("DELETE", `/tokens/${id}`),
  projects: () => send<ProjectSummary[]>("GET", "/projects"),
  createProject: (name: string) => send<Created>("POST", "/projects", { name }),
  renameProject: (id: string, name: string) =>
    send("PATCH", `/projects/${id}`, { name }),
  deleteProject: (id: string) => send("DELETE", `/projects/${id}`),
  createPlan: (projectId: string, plan: { feature: string; title: string }) =>
    send<Created>("POST", `/projects/${projectId}/plans`, plan),
  importPlan: (projectId: string, file: PlanFile, replaceVersion?: number) =>
    send<Created>("POST", `/projects/${projectId}/import`, {
      file,
      ...(replaceVersion && { replaceVersion }),
    }),
  plan: (id: string) => send<PlanView>("GET", `/plans/${id}`),
  deletePlan: (id: string) => send("DELETE", `/plans/${id}`),
  archivePlan: (id: string, archived: boolean) =>
    send("PATCH", `/plans/${id}`, { archived }),
  saveDraft: (id: string, version: number, plan: Plan) =>
    send<{ version: number }>("PUT", `/plans/${id}/draft`, { version, plan }),
  discard: (id: string, version: number) =>
    send("POST", `/plans/${id}/discard`, { version }),
  submit: (id: string, version: number) =>
    send("POST", `/plans/${id}/revisions`, { version }),
  revision: (id: string) => send<RevisionView>("GET", `/revisions/${id}`),
  approve: (revisionId: string) =>
    send<ApprovalAnswer>("POST", `/revisions/${revisionId}/approvals`),
  repository: (planId: string) =>
    send<RepositoryView>("GET", `/plans/${planId}/repository`),
  saveToRepository: (planId: string) => send("POST", `/plans/${planId}/export`),
  trace: (planId: string) => send<PlanTrace>("GET", `/plans/${planId}/trace`),
  acceptStep: (planId: string, step: string, fingerprints: string[]) =>
    send("POST", `/plans/${planId}/accept`, { step, fingerprints }),
  comment: (planId: string, target: Target, text: string) =>
    send("POST", `/plans/${planId}/threads`, { target, text }),
  reply: (threadId: string, text: string) =>
    send("POST", `/threads/${threadId}/comments`, { text }),
  resolve: (threadId: string, resolved: boolean) =>
    send("PATCH", `/threads/${threadId}`, { resolved }),
  glossary: (projectId: string) =>
    send<GlossaryTerm[]>("GET", `/projects/${projectId}/glossary`),
  addTerm: (projectId: string, entry: NewTerm) =>
    send("POST", `/projects/${projectId}/glossary`, entry),
  updateTerm: (id: string, version: number, entry: NewTerm) =>
    send("PUT", `/glossary/${id}`, { version, entry }),
  deleteTerm: (id: string, version: number) =>
    send("DELETE", `/glossary/${id}`, { version }),
  suggestions: (projectId: string) =>
    send<TermSuggestion[]>("GET", `/projects/${projectId}/suggestions`),
  acceptTerm: (id: string) => send("POST", `/suggestions/${id}/accept`),
  dismissTerm: (id: string) => send("DELETE", `/suggestions/${id}`),
  termHistory: (id: string) =>
    send<AuditEvent[]>("GET", `/glossary/${id}/history`),
};
