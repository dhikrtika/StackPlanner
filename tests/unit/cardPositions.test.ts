import { expect, it } from "vitest";
import { snapOffset, spreadCards, tooClose } from "@/core/cardPositions";

const point = (x: number, y: number) => ({ x, y });
const card = (id: string, x: number, y: number) => ({ id, x, y });

it("allows the exact routing limits on either axis", () => {
  expect(tooClose(point(0, 0), point(-350, -165))).toBe(false);
  expect(tooClose(point(0, 0), point(-349, -166))).toBe(false);
  expect(tooClose(point(0, 0), point(-349.9, 165.9))).toBe(true);
});

it("uses the nearest left edge up to half a column and breaks ties to the left", () => {
  const columns = [point(350, 700), point(0, 400)];
  expect(snapOffset([point(175, 0)], columns)).toEqual(point(-175, 0));
  expect(snapOffset([point(175.5, 0)], columns)).toEqual(point(174.5, 0));
  expect(snapOffset([point(-175.1, 0)], columns)).toEqual(point(0, 0));
  expect(snapOffset([point(22, 0)], [])).toEqual(point(0, 0));
});

it("finds the nearest free height across neighboring columns, including a single exact gap", () => {
  const fixed = [point(0, 0), point(250, 332), point(0, 498)];
  expect(snapOffset([point(10, 289)], fixed)).toEqual(point(-10, -123));
  expect(snapOffset([point(10, 400)], fixed)).toEqual(point(-10, -234));
  expect(snapOffset([point(-200, -30)], fixed)).toEqual(point(0, -136));
  expect(snapOffset([point(0, 166)], fixed)).toEqual(point(0, 0));
});

it("checks every member of a rigid selection, snapping the grabbed card", () => {
  expect(snapOffset([point(-40, 0), point(360, 170)], [point(0, 700), point(400, 200)]))
    .toEqual(point(40, -136));
});

function check(cards: ReturnType<typeof card>[]) {
  const spread = spreadCards(cards);
  expect(spreadCards([...cards].reverse())).toEqual(spread);
  const next = cards.map(({ id }) => ({ id, ...spread.get(id)! }));
  expect(spreadCards(next)).toEqual(spread);
  for (const [i, a] of next.entries()) {
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) throw Error("non-finite position");
    for (let j = 0; j < i; j++) {
      if (tooClose(a, next[j])) throw Error("still crowded");
      for (const axis of ["x", "y"] as const) {
        const order = Math.sign(cards[i][axis] - cards[j][axis]);
        if (tooClose(cards[i], cards[j]) && order * (a[axis] - next[j][axis]) < 0) throw Error("order changed");
      }
    }
  }
  return next;
}

it("leaves valid cards alone and only opens the missing gap in a tight row or column", () => {
  const cards = [card("a", -10, 10), card("b", 340, 10), card("c", 340, 176), card("d", 810, 310)];
  expect(check(cards)).toEqual(cards);
  expect(check([cards[0], card("b", 339, 10), card("c", 340, 175), cards[3]])[3]).toEqual(cards[3]);
  expect(check([cards[0], card("b", 339, 10)])).toEqual(cards.slice(0, 2));
  expect(check([cards[1], card("c", 340, 175)])).toEqual(cards.slice(1, 3));
});

it("settles collisions deterministically in one pass, including 200 identical positions", () => {
  const pile = check(Array.from({ length: 200 }, (_, i) => card(String(i), 0, 0)));
  // A compact grid instead of a single row or column thousands of pixels away.
  expect(Math.max(...pile.map(p => Math.max(p.x, p.y)))).toBeLessThan(4000);
  for (let seed = 1; seed <= 30; seed++) {
    check(Array.from({ length: 40 }, (_, i) =>
      card(String(i), ((i * 157 * seed) % 1300) - 600.2, (i * i * seed) % 580 - 200.6)));
  }
});

it("prefers down for equal vertical distances", () => {
  expect(snapOffset([point(0, 0)], [point(0, 0)])).toEqual(point(0, 166));
});

it("allows a neighbor exactly one column away after snapping", () => {
  expect(snapOffset([point(10, 0)], [point(0, 500), point(350, 0)])).toEqual(point(-10, 0));
});

it("allows equal columns and leaves distant cards alone", () => {
  expect(check([card("a", 100, 0), card("b", 200, 0), card("c", 300, 160)])[2].x).toBe(450);
  const far = card("far", 5000, 100);
  expect(check([...Array.from({ length: 10 }, (_, i) => card(String(i), 0, i * 10)), far]).at(-1)).toEqual(far);
});
