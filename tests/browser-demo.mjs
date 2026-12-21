import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect as playwrightExpect } from "@playwright/test";

const url = process.env.INBOX_TEST_URL || "http://localhost:3000";
const output = process.env.INBOX_VIDEO_PATH;
const expect = playwrightExpect.configure({ timeout: 25_000 });
const browser = await chromium.launch({ headless: true });
const viewport = { width: 1440, height: 1000 };
const context = await browser.newContext({
  viewport,
  ...(output ? { recordVideo: { dir: ".local/video", size: viewport } } : {}),
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const review = page.getByRole("region", { name: "Message review" });
const queue = page.getByRole("region", { name: "Message queue" });

async function caption(text, duration = 3800) {
  if (!output) return;
  await page.evaluate((message) => {
    let element = document.getElementById("demo-caption");
    if (!element) {
      element = document.createElement("div");
      element.id = "demo-caption";
      Object.assign(element.style, {
        position: "fixed", zIndex: "100", top: "9px", left: "50%", transform: "translateX(-40%)",
        background: "#1b1f37", color: "#fff", border: "1px solid #4d4d6b", borderRadius: "9px",
        padding: "9px 16px", textAlign: "center", maxWidth: "650px", minWidth: "410px",
        font: "600 14px / 1.35 Segoe UI, sans-serif", boxShadow: "0 3px 16px #19193527", pointerEvents: "none",
      });
      document.body.append(element);
    }
    element.textContent = message;
  }, text);
  await page.waitForTimeout(duration);
}

async function intake(mode, sample) {
  await page.getByRole("button", { name: "New message" }).click();
  const dialog = page.getByRole("dialog");
  if (mode) await dialog.getByRole("button", { name: mode, exact: true }).click();
  await dialog.getByRole("button", { name: sample, exact: true }).click();
  if (output) await page.waitForTimeout(900);
  await dialog.getByRole("button", { name: "Process message" }).click();
  await expect(dialog).toHaveCount(0);
}

try {
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Intake inbox" })).toBeVisible();
  await expect(review.getByRole("heading", { name: "Message review" })).toBeVisible();
  await caption("One Inbox · Review incoming messages for all six departments.");
  if (process.env.INBOX_SCREENSHOT_PATH) await page.screenshot({ path: process.env.INBOX_SCREENSHOT_PATH });

  await intake(null, "Booking request");
  await expect(review.getByText("4,200,000", { exact: true })).toBeVisible();
  await review.getByText("Register lookups", { exact: true }).click();
  await expect(review.getByText("Ayesha · Maple Properties", { exact: true })).toHaveCount(2);
  await caption("A Roman Urdu booking becomes a Sales draft. Plot and dealer matches are available for review.");

  await review.getByRole("button", { name: "Edit records" }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Sale price (PKR)").fill("4250000");
  if (output) await page.waitForTimeout(1300);
  await editor.getByRole("button", { name: "Check changes" }).click();
  await expect(review.getByText("4,250,000", { exact: true })).toBeVisible();
  await caption("A reviewer corrects the sale price and checks the draft before approving.");
  await review.getByRole("button", { name: "Confirm & approve" }).click();
  await expect(review.getByRole("heading", { name: "Approved records" })).toBeVisible();
  await expect(review.getByText(/Confirmed by/)).toBeVisible();
  await page.reload();
  await expect(review.getByRole("heading", { name: "Approved records" })).toBeVisible();
  await caption("Approval saves the record. It remains in the inbox after a reload.");

  await intake(null, "Payment + complaint");
  await expect(review.getByText("How much did you pay in PKR?")).toBeVisible();
  await expect(review.getByRole("button", { name: "Confirm & approve" })).toBeDisabled();
  await expect(review.getByRole("heading", { name: "Service complaint" })).toBeAttached();
  await caption("One message produces Finance and Customer Service records. The missing amount blocks approval.");
  await review.getByRole("button", { name: "Add reply" }).click();
  await review.getByRole("textbox", { name: "Sender’s reply" }).fill("Amount PKR 125,000. Reference ET-620441.");
  await review.getByRole("button", { name: "Recheck message" }).click();
  await expect(review.getByRole("button", { name: "Confirm & approve" })).toBeEnabled();
  await review.getByRole("button", { name: "Confirm & approve" }).click();
  await expect(review.getByRole("heading", { name: "Approved records" })).toBeVisible();
  await caption("The sender’s reply fills the gap. Both department records are saved together.");

  await intake("Image", "Use a sample attachment");
  await expect(review.getByRole("link", { name: "View source image" })).toBeVisible();
  await expect(review.getByText("ET-741629", { exact: true })).toBeVisible();
  await caption("A sample deposit slip routes to Finance with its amount and reference.");

  await intake("Voice note", "Use a sample attachment");
  await expect(review.getByText("Voice transcript", { exact: true })).toBeVisible();
  await expect(review.getByText("D", { exact: true })).toBeVisible();
  await expect(review.getByText("What number should we call you on?")).toBeVisible();
  await expect(review.getByRole("button", { name: "Confirm & approve" })).toBeDisabled();
  await caption("The sample voice note corrects Block C to Block D. The missing number stays open for follow-up.");
  const asset = queue.getByRole("button", { name: /Sales enquiry.*Sales desk relay/ });
  await expect(asset.first()).toBeVisible();
  await caption("Sample media uses prepared transcriptions. A configured provider can process new uploads.", 4800);
  assert.deepEqual(errors, []);
  console.log("Browser verified text intake, register lookups, edit, database-backed approval, multi-route follow-up, image and voice.");
} catch (error) {
  if (errors.length) console.error(errors.join("\n"));
  if (process.env.INBOX_SCREENSHOT_PATH) await page.screenshot({ path: process.env.INBOX_SCREENSHOT_PATH });
  throw error;
} finally {
  await context.close();
  if (output) {
    await mkdir(".local/video", { recursive: true });
    await page.video().saveAs(output);
  }
  await browser.close();
}
