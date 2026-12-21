import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import { readFile } from "node:fs/promises";
import type { InboxItem, ReviewRecord } from "../shared/domain";

type ApprovedSource = Omit<InboxItem, "records" | "approvedAt" | "approvedBy">;
type ApprovedRow = { source: ApprovedSource; approved_at: Date; approved_by: string; records: ReviewRecord[] };

@Injectable()
export class Database implements OnApplicationShutdown {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8, connectionTimeoutMillis: 5000 });

  async initialize(seed = process.env.DEMO_MODE === "true") {
    if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before starting One Inbox.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(913418)");
      await client.query(await readFile("api/schema.sql", "utf8"));
      if (seed) await client.query(await readFile("api/seed.sql", "utf8"));
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async approved(id?: string): Promise<InboxItem[]> {
    const query = await this.pool.query<ApprovedRow>(
      `SELECT a.source, a.approved_at, a.approved_by,
        jsonb_agg(r.record ORDER BY r.position) AS records
       FROM approved_messages a JOIN department_records r ON r.message_id = a.id
       ${id ? "WHERE a.id = $1" : ""}
       GROUP BY a.id ORDER BY a.approved_at DESC LIMIT 200`,
      id ? [id] : [],
    );
    return query.rows.map((row) => ({
      ...row.source, records: row.records, approvedAt: row.approved_at.toISOString(), approvedBy: row.approved_by,
    }));
  }

  async approve(item: InboxItem, email: string) {
    const client = await this.pool.connect();
    const { records, ...source } = item;
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        `INSERT INTO approved_messages (id, source, approved_at, approved_by)
         VALUES ($1, $2, now(), $3) ON CONFLICT DO NOTHING RETURNING id`,
        [source.id, { ...source, status: "approved" }, email],
      );
      if (inserted.rowCount) {
        for (const [index, record] of records.entries()) {
          await client.query(
            "INSERT INTO department_records (message_id, position, department, record) VALUES ($1, $2, $3, $4)",
            [source.id, index, record.department, record],
          );
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return (await this.approved(source.id))[0];
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
