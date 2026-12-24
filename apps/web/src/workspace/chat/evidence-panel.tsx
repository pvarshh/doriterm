import { useEffect, useState } from "react";
import type { HcConnection } from "@doriface/client";
import { teamEvidence, type Evidence } from "./runner.ts";

export function EvidencePanel({ connection, team, hosts }: { connection: HcConnection; team: string; hosts: string }) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState("");
  const [refresh, retry] = useState(0);
  const [data, setData] = useState<Evidence>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    if (open) {
      setError(false);
      void teamEvidence(connection, team, selected || undefined, hosts.split(",").filter(Boolean)).then(
        (result) => {
          if (current) setData(result);
          return undefined;
        },
        () => {
          if (current) setError(true);
        },
      );
    }
    return () => {
      current = false;
    };
  }, [connection, team, selected, open, refresh, hosts]);
  const graph = data?.graph;
  return (
    <section className="factory-evidence">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Run evidence
      </button>
      {open && (
        <div>
          {error ? (
            <p>
              Couldn’t reach the team runner. <button onClick={() => retry(refresh + 1)}>Retry</button>
            </p>
          ) : !data ? (
            <p>Loading evidence…</p>
          ) : !data.runs.length ? (
            <p>No ensemble runs yet.</p>
          ) : (
            <>
              <label>
                Run{" "}
                <select value={selected || graph?.id} onChange={(e) => select(e.target.value)}>
                  {data.runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {new Date(r.stamp).toLocaleTimeString()} · {r.title}
                    </option>
                  ))}
                </select>
              </label>
              {graph && (!selected || graph.id === selected) ? (
                <div key={graph.id} className="evidence-branches">
                  <details>
                    <summary>Brief</summary>
                    <p>{graph.request}</p>
                  </details>
                  {graph.agents.map((agent, i) => (
                    <details key={i}>
                      <summary>
                        {agent.name} · {agent.work.join(", ")}
                      </summary>
                      <p>{agent.reason}</p>
                      <p>{agent.finding || "Awaiting finding"}</p>
                      {agent.sources
                        .filter((s) => /^https?:\/\//i.test(s))
                        .map((s, j) => (
                          <a key={s} href={s} target="_blank" rel="noreferrer">
                            Source {j + 1} · {s.split("/")[2]}
                          </a>
                        ))}
                      {agent.receipts.map((r, j) => (
                        <p key={j} className="evidence-receipt">
                          {r}
                        </p>
                      ))}
                    </details>
                  ))}
                  <details open>
                    <summary>Team decision</summary>
                    <p>{graph.answer || "Awaiting decision"}</p>
                  </details>
                </div>
              ) : (
                <p>Loading run…</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
