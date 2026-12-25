import { useQuery } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import { useState } from "react";
import { api, isSignedOut, messageOf } from "./api.ts";
import { Editor } from "./Editor.tsx";
import { leftBehind } from "./edit/draftSaver.ts";
import { Home } from "./home/Home.tsx";
import { newId } from "./newId.ts";
import { usePath } from "./route.ts";
import { SignedOut, SignIn } from "./SignIn.tsx";
import { Link } from "./ui.tsx";

export function App() {
  const path = usePath();
  return path === "/sign-in" ? <SignIn /> : <SignedIn path={path} />;
}

function SignedIn({ path }: { path: string }) {
  const { data, error } = useQuery({
    queryKey: ["person"],
    queryFn: api.person,
  });
  if (isSignedOut(error)) return <SignedOut />;
  if (!data) {
    return error && <SignedOut reason={messageOf(error)} />;
  }
  const id = path.match(/^\/plans\/([^/]+)$/)?.[1];
  return id ? <PlanPage key={id} id={id} /> : <Home />;
}

function PlanPage({ id }: { id: string }) {
  const [loads, setLoads] = useState(0);
  // Each visit asks for itself. A slow answer to an earlier visit can be from
  // before the last edit.
  const [visit] = useState(() => newId());
  const { data, error, refetch } = useQuery({
    queryKey: ["plan", id, visit],
    queryFn: async () => {
      await leftBehind(id);
      return api.plan(id);
    },
    gcTime: 0, // Coming back must never start from an old draft.
  });
  if (data) {
    return (
      <ReactFlowProvider key={loads}>
        <Editor
          view={data}
          onReload={async () => {
            await refetch();
            setLoads((count) => count + 1);
          }}
        />
      </ReactFlowProvider>
    );
  }
  return (
    <main className="space-y-3 p-8">
      <p role={error ? "alert" : "status"}>
        {error ? messageOf(error) : "Opening the plan"}
      </p>
      <Link to="/" className="underline">
        All plans
      </Link>
    </main>
  );
}
