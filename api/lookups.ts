import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import { emptyFacts, normalizePlot, type Facts, type Fields } from "../shared/domain";
import { Database } from "./database";

const plotArgs = z.object({ plot: z.string().trim().min(1).max(24) }).strict();
const dealerArgs = z.object({ name: z.string().trim().min(2).max(120) }).strict();
// Finds the plot as written, number first, or with other leading zeros: C-60 and 60-C both find C-060.
const registeredPlot = `SELECT plot_number FROM plots
  WHERE plot_number IN ($1, $2) OR $3::text IS NOT NULL AND (
    split_part(plot_number, '-', 1) = $3 AND ltrim(split_part(plot_number, '-', 2), '0') = ltrim($4::text, '0')
    OR split_part(plot_number, '-', 2) = $3 AND ltrim(split_part(plot_number, '-', 1), '0') = ltrim($4::text, '0'))
  ORDER BY (plot_number = $1) DESC, (plot_number = $2) DESC, plot_number LIMIT 1`;

export const lookupTools = {
  lookup_plot: { description: "Find a plot by its number in block-first or number-first order and check its block, size and status.", schema: plotArgs, field: "plot" },
  lookup_owner: { description: "Find the registered owner's name for an exact plot number.", schema: plotArgs, field: "plot" },
  lookup_dealer: { description: "Find a registered dealer by agent name or company.", schema: dealerArgs, field: "name" },
  lookup_dues: { description: "Find the open installment count and total due in PKR for an exact plot number.", schema: plotArgs, field: "plot" },
} as const;
export type ToolName = keyof typeof lookupTools;

@Injectable()
export class Lookups {
  constructor(@Inject(Database) private readonly db: Database) {}

  async call(tool: ToolName, input: unknown) {
    const pool = this.db.pool;
    if (tool === "lookup_dealer") {
      const { name } = dealerArgs.parse(input);
      const result = await pool.query<NonNullable<Facts["dealer"]>>(
        `SELECT name, company FROM dealers
         WHERE lower(name) = lower($1) OR lower(company) = lower($1)
            OR lower(company || ' - ' || name) = lower($1)
         LIMIT 2`, [name],
      );
      return result.rows.length === 1 ? result.rows[0] : null;
    }
    const { plot } = plotArgs.parse(input);
    const key = normalizePlot(plot);
    const parts = /^([A-Z]{1,2})-(\d{2,5})$/.exec(key);
    const keys = [key, parts ? `${parts[2]}-${parts[1]}` : key, parts?.[1] ?? null, parts?.[2] ?? null];
    switch (tool) {
      case "lookup_plot":
        return (await pool.query<NonNullable<Facts["plot"]>>(
          `SELECT plot_number AS plot, block, size, status FROM plots WHERE plot_number = (${registeredPlot})`, keys,
        )).rows[0] ?? null;
      case "lookup_owner":
        return (await pool.query<NonNullable<Facts["owner"]>>(
          `SELECT plot_number AS plot, name FROM owners WHERE plot_number = (${registeredPlot})`, keys,
        )).rows[0] ?? null;
      case "lookup_dues":
        return (await pool.query<NonNullable<Facts["dues"]>>(
          `SELECT plot_number AS plot, installments, amount FROM dues WHERE plot_number = (${registeredPlot})`, keys,
        )).rows[0] ?? null;
    }
  }

  async facts(fields: Fields): Promise<Facts> {
    const facts = emptyFacts();
    const jobs: Promise<void>[] = [];
    if (typeof fields.plot === "string") {
      const args = { plot: fields.plot };
      jobs.push(
        this.call("lookup_plot", args).then((value) => { facts.plot = value as Facts["plot"]; }),
        this.call("lookup_owner", args).then((value) => { facts.owner = value as Facts["owner"]; }),
        this.call("lookup_dues", args).then((value) => { facts.dues = value as Facts["dues"]; }),
      );
    }
    if (typeof fields.dealer === "string") {
      jobs.push(this.call("lookup_dealer", { name: fields.dealer }).then((value) => { facts.dealer = value as Facts["dealer"]; }));
    }
    await Promise.all(jobs);
    return facts;
  }
}
