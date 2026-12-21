import { HttpException, HttpStatus, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const loginSchema = z.union([
  z.object({ demo: z.literal(true) }).strict(),
  z.object({ email: z.string().email().max(180), password: z.string().min(1).max(256) }).strict(),
]);

const cookie = "one_inbox_session";
const duration = 8 * 60 * 60;
const hash = (text: string) => createHash("sha256").update(text).digest();
type Staff = { name: string; email: string };

@Injectable()
export class Sessions {
  readonly demo = process.env.DEMO_MODE === "true";
  readonly openDemo = this.demo && process.env.PUBLIC_DEMO !== "false";
  readonly #sessions = new Map<string, { staff: Staff; expires: number }>();
  #failureWindow = { start: 0, count: 0 };

  checkConfig() {
    if (!this.openDemo && (!process.env.STAFF_EMAIL || (process.env.STAFF_PASSWORD?.length ?? 0) < 12)) {
      throw new Error("Set STAFF_EMAIL and a STAFF_PASSWORD with at least 12 characters for the protected workspace.");
    }
  }

  signIn(input: z.infer<typeof loginSchema>) {
    for (const [token, session] of this.#sessions) {
      if (session.expires < Date.now()) this.#sessions.delete(token);
    }
    const email = process.env.STAFF_EMAIL ?? "staff@oneinbox.local";
    const password = process.env.STAFF_PASSWORD ?? "demo-inbox-2026";
    const demoLogin = "demo" in input;
    if (demoLogin && !this.openDemo) throw new UnauthorizedException("Automatic demo access is disabled.");
    if (!demoLogin) {
      const now = Date.now();
      if (now - this.#failureWindow.start > 60_000) this.#failureWindow = { start: now, count: 0 };
      if (this.#failureWindow.count >= 20) throw new HttpException("Too many sign-in attempts. Try again in one minute.", HttpStatus.TOO_MANY_REQUESTS);
      const emailMatches = timingSafeEqual(hash(input.email.toLowerCase()), hash(email.toLowerCase()));
      const passwordMatches = timingSafeEqual(hash(input.password), hash(password));
      if (!emailMatches || !passwordMatches) {
        this.#failureWindow.count++;
        throw new UnauthorizedException("The email or password is incorrect.");
      }
    }
    if (this.#sessions.size >= 2000) throw new HttpException("Too many active sessions. Try again later.", HttpStatus.TOO_MANY_REQUESTS);
    const staff = demoLogin ? { name: "Demo Reviewer", email: "staff@oneinbox.local" } : { name: this.demo ? "Demo Reviewer" : "Staff Reviewer", email };
    const token = randomBytes(32).toString("base64url");
    this.#sessions.set(token, { staff, expires: Date.now() + duration * 1000 });
    return { staff, cookie: this.#cookie(token, duration) };
  }

  find(header?: string) {
    const token = this.#token(header);
    const session = token ? this.#sessions.get(token) : undefined;
    return session && session.expires > Date.now() ? session.staff : null;
  }

  require(header?: string) {
    const staff = this.find(header);
    if (!staff) throw new UnauthorizedException("Please sign in to continue.");
    return staff;
  }

  signOut(header?: string) {
    const token = this.#token(header);
    if (token) this.#sessions.delete(token);
    return this.#cookie("", 0);
  }

  #token(header?: string) {
    return header?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
  }

  #cookie(token: string, age: number) {
    return `${cookie}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${process.env.COOKIE_SECURE === "true" ? "; Secure" : ""}`;
  }
}
