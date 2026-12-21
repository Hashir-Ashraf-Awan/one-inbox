import "reflect-metadata";
import {
  BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Inject, Injectable, Module, Param,
  Patch, Post, Res, UploadedFile, UseGuards, UseInterceptors, type CanActivate, type ExecutionContext,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FileInterceptor } from "@nestjs/platform-express";
import { z } from "zod";
import { channels, recordSchema } from "../shared/domain";
import { Agent } from "./agent";
import { Database } from "./database";
import { Inbox, maxAttachment } from "./inbox";
import { Lookups } from "./lookups";
import { Sessions, loginSchema } from "./session";

const intake = z.object({
  channel: channels, text: z.string().trim().max(8000).default(""), sender: z.string().trim().max(100).default(""),
}).strict();
const revision = z.number().int().positive();
const edit = z.object({ revision, records: z.array(recordSchema).max(6) }).strict();
const followup = z.object({ revision, text: z.string().trim().min(2).max(4000) }).strict();
const approval = z.object({
  revision, acknowledged: z.boolean().default(false), resolution: z.string().trim().max(1000).default(""),
}).strict();
const idSchema = z.string().uuid();

function checked<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue.path.join(".");
    throw new BadRequestException(path ? `${path}: ${issue.message}` : issue.message);
  }
  return parsed.data;
}

type CookieResponse = { setHeader(name: string, value: string): void };

@Injectable()
class IntakeGuard implements CanActivate {
  constructor(@Inject(Sessions) private readonly sessions: Sessions) {}

  canActivate(context: ExecutionContext) {
    const { headers } = context.switchToHttp().getRequest<{ headers: { cookie?: string } }>();
    this.sessions.require(headers.cookie);
    return true;
  }
}

@Controller()
class InboxController {
  constructor(@Inject(Inbox) private readonly inbox: Inbox, @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Agent) private readonly agent: Agent, @Inject(Database) private readonly db: Database) {}

  @Get("health")
  async health() {
    await this.db.pool.query("SELECT 1");
    return { status: "ok" };
  }

  @Get("session")
  info(@Headers("cookie") cookie?: string) {
    return { staff: this.sessions.find(cookie), demo: this.sessions.demo, openDemo: this.sessions.openDemo, provider: this.agent.hasProvider };
  }

  @Post("session")
  @HttpCode(200)
  login(@Body() body: unknown, @Res({ passthrough: true }) response: CookieResponse) {
    const session = this.sessions.signIn(checked(loginSchema, body));
    response.setHeader("Set-Cookie", session.cookie);
    return { staff: session.staff, demo: this.sessions.demo, openDemo: this.sessions.openDemo, provider: this.agent.hasProvider };
  }

  @Delete("session")
  logout(@Headers("cookie") cookie: string | undefined, @Res({ passthrough: true }) response: CookieResponse) {
    response.setHeader("Set-Cookie", this.sessions.signOut(cookie));
    return { ok: true };
  }

  @Get("inbox")
  list(@Headers("cookie") cookie?: string) {
    this.sessions.require(cookie);
    return this.inbox.list();
  }

  @Post("inbox")
  @UseGuards(IntakeGuard)
  @UseInterceptors(FileInterceptor("attachment", { limits: { fileSize: maxAttachment, files: 1, fields: 3, fieldSize: 35_000, parts: 5 } }))
  stage(@Body() body: unknown, @UploadedFile() file?: Express.Multer.File) {
    return this.inbox.ingest(checked(intake, body), file);
  }

  @Patch("inbox/:id")
  update(@Headers("cookie") cookie: string | undefined, @Param("id") id: string, @Body() body: unknown) {
    this.sessions.require(cookie);
    const input = checked(edit, body);
    return this.inbox.edit(checked(idSchema, id), input.revision, input.records);
  }

  @Post("inbox/:id/reply")
  reply(@Headers("cookie") cookie: string | undefined, @Param("id") id: string, @Body() body: unknown) {
    this.sessions.require(cookie);
    const input = checked(followup, body);
    return this.inbox.reply(checked(idSchema, id), input.revision, input.text);
  }

  @Post("inbox/:id/approve")
  confirm(@Headers("cookie") cookie: string | undefined, @Param("id") id: string, @Body() body: unknown) {
    const { email } = this.sessions.require(cookie);
    const input = checked(approval, body);
    return this.inbox.approve(checked(idSchema, id), input.revision, email, input.acknowledged, input.resolution);
  }
}

@Module({ controllers: [InboxController], providers: [Database, Lookups, Agent, Inbox, Sessions, IntakeGuard] })
class AppModule {}

async function main() {
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn", "log"] });
  app.enableShutdownHooks();
  try {
    app.get(Sessions).checkConfig();
    await app.get(Database).initialize();
    await app.get(Inbox).initialize();
    await app.listen(Number(process.env.API_PORT || 3001), "127.0.0.1");
  } catch (error) {
    await app.close();
    throw error;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "API startup failed.");
  process.exitCode = 1;
});
