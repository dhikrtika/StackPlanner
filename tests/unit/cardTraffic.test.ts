import { expect, test } from "vitest";
import { projectToFlow } from "@/ui/flowMapping";
import { cardTraffic, trafficKey, rateLabel } from "@/ui/traffic";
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
  expect([0, 0.9, 417, 1157, 9999, 10000, 12345, 1200000].map(rateLabel))
    .toEqual(["0/s", "<1/s", "417/s", "1,157/s", "9,999/s", "10K/s", "12.3K/s", "1.2M/s"]);
});

test("a near limit remains a warning on the card", () => {
  const card = cardTraffic(nineParts).cards.get("sql")!;
  expect(card.flow?.status).toBe("near");
  expect(card.status).toBe("warn");
});
