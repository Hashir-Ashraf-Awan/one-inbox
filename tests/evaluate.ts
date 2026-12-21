import "reflect-metadata";
import { readFile } from "node:fs/promises";
import { Database } from "../api/database";
import { Lookups } from "../api/lookups";
import { Agent } from "../api/agent";
import { type Department, type Field } from "../shared/domain";
import { cases } from "./cases";

const live = process.argv.includes("--live");
if (!live) process.env.DEMO_MODE = "true";
const db = new Database();
const agent = new Agent(new Lookups(db));

async function main() {
  if (live && !agent.hasProvider) throw new Error("Set OPENAI_API_KEY for the live eval.");
  await db.initialize(true);
  let routePass = 0;
  let fieldPass = 0;
  let fieldCount = 0;
  let fullPass = 0;
  const rows = [];
  for (const test of cases) {
    const channel = test.channel ?? "WhatsApp";
    let source = test.source;
    if (test.attachment) {
      const name = test.attachment;
      const buffer = await readFile(`public/samples/${name}`);
      source = await agent.readMedia({ name, buffer, mime: name.endsWith(".mp3") ? "audio/mpeg" : "image/png" }, "", !live);
    }
    const draft = await agent.process(source, channel, !live);
    const actual = draft.records.map((record) => record.department).sort();
    const expected = Object.keys(test.expected).sort() as Department[];
    const routesMatch = actual.join(",") === expected.join(",");
    if (routesMatch) routePass++;
    const issues = [];
    if (!routesMatch) issues.push(`routes ${actual.join("+") || "none"}, expected ${expected.join("+") || "none"}`);
    if (draft.status !== test.status) issues.push(`status ${draft.status}, expected ${test.status}`);
    if (draft.flagged !== (test.flagged ?? false)) issues.push("flag mismatch");
    const questions = [...draft.questions, ...draft.records.flatMap((record) => record.questions)].join(" ").toLowerCase();
    if (test.question && !questions.includes(test.question)) issues.push("missing expected question");
    for (const department of expected) {
      const matching = draft.records.find((record) => record.department === department);
      for (const [key, value] of Object.entries(test.expected[department] ?? {})) {
        fieldCount++;
        const found = matching?.fields[key as Field];
        if (found === value) fieldPass++;
        else issues.push(`${department}.${key}=${found}, expected ${value}`);
      }
    }
    if (!issues.length) fullPass++;
    rows.push({ case: test.label, result: issues.length ? "FAIL" : "PASS", checks: issues.join("; ") });
  }
  console.table(rows);
  console.log(`${live ? "OpenAI" : "Demo"}  ·  routing ${routePass}/${cases.length}  ·  fields ${fieldPass}/${fieldCount}  ·  full cases ${fullPass}/${cases.length}`);
  if (fullPass !== cases.length) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Evaluation failed.");
  process.exitCode = 1;
}).finally(() => db.onApplicationShutdown());
