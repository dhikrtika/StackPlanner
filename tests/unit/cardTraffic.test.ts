import { expect, test } from "vitest";
import { projectToFlow } from "@/ui/flowMapping";
import { cardTraffic, trafficKey, rateLabel, peakComparison, rateWords } from "@/ui/traffic";
import { nineParts } from "../canvases";

test("only calculation changes invalidate the traffic result", () => {
  const flow = projectToFlow(nineParts);
  const key = trafficKey(flow);
  flow.nodes[0].position.x++;
  flow.nodes[1].data.label = "Another name";
  flow.name = "Renamed";
  expect(trafficKey(flow)).toBe(key);
  expect(trafficKey({ ...flow, edges: flow.edges.slice(1) })).not.toBe(key);
  expect(trafficKey({ ...flow, nodes: flow.nodes.slice(1) })).not.toBe(key);
  flow.nodes[1].data.capacity = 1;
  expect(trafficKey(flow)).not.toBe(key);
});

test("peak rates use compact units only from ten thousand", () => {
  expect([0, 0.9, 417, 1157, 9999, 10000, 11600, 12345, 1200000].map(rateLabel))
    .toEqual(["0/s", "<1/s", "417/s", "1,157/s", "9,999/s", "10k/s", "12k/s", "12k/s", "1.2M/s"]);
});

test("a near limit remains a warning on the card", () => {
  const card = cardTraffic(nineParts).cards.get("sql")!;
  expect(card.flow?.status).toBe("near");
  expect(card.status).toBe("warn");
});

test("peak comparison keeps the capacity precision and grouped digits", () => {
  expect(peakComparison(1.5, 1.5)).toBe("1.5 of 1.5 requests per second");
  expect(peakComparison(12345.5, 12345.5)).toBe("12,345.5 of 12,345.5 requests per second");
  expect(peakComparison(0.6, 1)).toBe("<1 of 1 request per second");
  expect(rateWords(11600)).toBe("11,600 requests per second");
});

test("speed comparisons discard multiplication noise and preserve fractional peaks", () => {
  const peak = (86_400 * 3 / 86_400) * 1.1;
  expect.soft(peakComparison(peak, 1e-16)).toBe("3.3 of 0.0000000000000001 requests per second");
  expect.soft(rateWords(peak, 1e-16)).toBe("3.3 requests per second");
  expect.soft(peakComparison(1000 / 3, 1.1 * 3)).toBe("333.3 of 3.3 requests per second");
  expect.soft(peakComparison(0.5, 0.5)).toBe("0.5 of 0.5 requests per second");
  expect.soft(peakComparison(0.001, 0.5)).toBe("<1 of 0.5 requests per second");
  expect.soft(peakComparison(0, 1.5)).toBe("0 of 1.5 requests per second");
  expect.soft(rateWords(1.5)).toBe("2 requests per second");
});
