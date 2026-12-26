import { describe, expect, it } from "vitest";
import { CATALOG } from "@/core/catalog";
import { computeNode, type Catalog, type PaidBilling } from "@/core/costEngine";
import type { PlanChoice, Workload } from "@/shared/types";
import { breakingPoint, summaryLine } from "@/ui/cost";

const workload = (dau: number): Workload => ({ dau, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300, peakFactor: 5, readShare: 0.8 });

function textFor(id: string, plan: PlanChoice, dau: number, catalog: Catalog = CATALOG) {
  return summaryLine(computeNode({ id, service: id, plan }, workload(dau), catalog));
}

describe("the side panel's summary line", () => {
  it("is right for every service and plan in the catalog, at 1,000 DAU", () => {
    const rows = CATALOG.flatMap((s) =>
      (s.freePlan === undefined ? (["paid"] as const) : (["free", "paid"] as const)).map(
        (plan) => `${s.name} ${plan === "free" ? s.freePlan : s.paidPlan.name}: ${textFor(s.id, plan, 1_000)}`,
      ),
    );
    expect(rows).toEqual([
      "Vercel Hobby: Inside free tier",
      "Vercel Pro: Flat monthly price",
      "Cloudflare Pages Free: Inside free tier",
      "Cloudflare Pages Workers Paid: Flat monthly price",
      "Render Free: Inside free tier",
      "Render Paid: Pay for what you use",
      "Vercel Functions Hobby: Inside free tier",
      "Vercel Functions Pro: Pay for what you use",
      "Supabase Free: Inside free tier",
      "Supabase Pro: Inside plan allowance",
      "Neon Free: Inside free tier",
      "Neon Launch: Pay for what you use",
      "Upstash Redis Free: Inside free tier",
      "Upstash Redis Pay as you go: Pay for what you use",
      "Gemini 3.8 Flash Paid: Pay for what you use",
      "Gemini 3.5 Flash-Lite Paid: Pay for what you use",
      "GPT-5.4 nano Paid: Pay for what you use",
      "Claude Haiku 5.5 Paid: Pay for what you use",
    ]);
  });

  it("still warns about limits", () => {
    expect(textFor("supabase", "free", 5_000)).toBe("Over free tier");
    expect(textFor("supabase", "paid", 1_000_000)).toBe("Over plan allowance");
  });

  const withBilling = (paid: PaidBilling): Catalog => [{ ...CATALOG[0], meters: [{ ...CATALOG[0].meters[0], paid }] }];

  it.each<[string, PaidBilling, string]>([
    ["unlimited use", { type: "metered", included: Infinity, price: 0.1, per: 1 }, "Flat monthly price"],
    ["use at no charge", { type: "metered", included: 0, price: 0, per: 1 }, "Flat monthly price"],
    ["use charged from the first unit", { type: "metered", included: 0, price: 0.1, per: 1 }, "Pay for what you use"],
    ["paid instances", { type: "instances", price: 7, per: 100 }, "Pay for what you use"],
  ])("follows the billing data, not the service: %s", (_name, paid, expected) => {
    expect(textFor("vercel", "paid", 1_000, withBilling(paid))).toBe(expected);
  });
});

it("marks only rounded breaking points as approximate", () => {
  expect(breakingPoint(1)).toBe("at 1 daily user");
  expect(breakingPoint(1.04)).toBe("at about 1 daily user");
  expect(breakingPoint(432000.00000000006)).toBe("at 432,000 daily users");
  expect(breakingPoint(86400)).toBe("at about 86,000 daily users");
});
