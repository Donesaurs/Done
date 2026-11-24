import type { Database } from "bun:sqlite";
import type { ProposalDraft } from "./types.ts";

export type ProposalState = "pending" | "accepted" | "rejected" | "expired" | "applied";

export type Proposal = {
  id: string;
  jobId: string | null;
  runId: string | null;
  kind: ProposalDraft["kind"];
  title: string;
  payload: Record<string, unknown>;
  state: ProposalState;
  createdAt: number;
  decidedAt: number | null;
};

type Row = {
  id: string;
  job_id: string | null;
  run_id: string | null;
  kind: ProposalDraft["kind"];
  title: string;
  payload: string;
  state: ProposalState;
  created_at: number;
  decided_at: number | null;
};

function fromRow(row: Row): Proposal {
  return {
    id: row.id,
    jobId: row.job_id,
    runId: row.run_id,
    kind: row.kind,
    title: row.title,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    state: row.state,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export class ProposalStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  create(drafts: ProposalDraft[], link: { jobId?: string; runId?: string } = {}) {
    const insert = this.db.query(
      "insert into proposals (id, job_id, run_id, kind, title, payload, state, created_at) values (?, ?, ?, ?, ?, ?, 'pending', ?)",
    );
    return this.db.transaction(() =>
      drafts.map((draft) => {
        const id = crypto.randomUUID();
        insert.run(id, link.jobId ?? null, link.runId ?? null, draft.kind, draft.title, JSON.stringify(draft.payload), this.now());
        return id;
      }),
    )();
  }

  get(id: string) {
    const row = this.db.query("select * from proposals where id = ?").get(id) as Row | null;
    return row ? fromRow(row) : null;
  }

  pending() {
    return (this.db.query("select * from proposals where state = 'pending' order by created_at").all() as Row[]).map(fromRow);
  }

  decide(id: string, decision: "accepted" | "rejected") {
    const result = this.db
      .query("update proposals set state = ?, decided_at = ? where id = ? and state = 'pending'")
      .run(decision, this.now(), id);
    return result.changes === 1;
  }

  markApplied(id: string) {
    return this.db.query("update proposals set state = 'applied' where id = ? and state = 'accepted'").run(id).changes === 1;
  }
}
