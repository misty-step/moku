import test from "node:test";
import assert from "node:assert/strict";
import { nearest, point, pointIndex, stars } from "../src/geometry";
import { refusal, replay } from "../src/go";
import { point as parse, vertex } from "../src/kata";
import type { Size } from "../src/types";

const sizes: Size[] = [9, 13, 19];

test("pointIndex maps valid coordinates and rejects off-board strings", () => {
  assert.equal(pointIndex("E5", 9), 40);
  assert.equal(point(pointIndex("A9", 9)!, 9), "A9");
  assert.equal(point(pointIndex("J1", 9)!, 9), "J1");
  assert.equal(pointIndex("I5", 9), null);
  assert.equal(pointIndex("K5", 9), null);
  assert.equal(pointIndex("A10", 9), null);
  assert.equal(pointIndex("T19", 19), 18);
});

test("every point has one name, shared by the board and the engine", () => {
  for (const size of sizes)
    for (let i = 0; i < size * size; i++) {
      assert.equal(pointIndex(point(i, size), size), i);
      assert.equal(vertex(i, size), point(i, size));
      assert.equal(parse(vertex(i, size), size), i);
    }
  assert.equal(point(-1, 19), "Pass");
  assert.equal(parse(vertex(-1, 19), 19), -1);
});

test("star points mark the traditional intersections", () => {
  const names = (size: Size) =>
    stars(size)
      .map(([x, y]) => point(y * size + x, size))
      .sort();
  assert.deepEqual(names(9), ["C3", "C7", "E5", "G3", "G7"]);
  assert.deepEqual(names(13), ["D10", "D4", "G7", "K10", "K4"]);
  assert.equal(names(19).length, 9);
  assert(names(19).includes("K10") && names(19).includes("Q16"));
});

test("a press means the closest intersection, out to the wood past the corners", () => {
  for (const size of sizes) {
    const last = size - 1;
    for (let i = 0; i < size * size; i++) {
      const x = i % size;
      const y = Math.floor(i / size);
      // Up to nearly half a line off in any direction is still this point.
      for (const [dx, dy] of [
        [0, 0],
        [0.45, -0.45],
        [-0.45, 0.45],
      ])
        assert.equal(nearest((x + dx) / last, (y + dy) / last, size), i);
    }
    assert.equal(nearest(-0.1, -0.1, size), 0);
    assert.equal(nearest(1.1, 1.1, size), size * size - 1);
  }
});

test("a finger beside a stone settles on the closest free point, never far away", () => {
  const taken = new Set([40]);
  const free = (i: number) => !taken.has(i);
  // On E5's stone but leaning right: F5.
  assert.equal(nearest(4.3 / 8, 4.05 / 8, 9, free), 41);
  // Directly on a point it may use, nothing moves.
  assert.equal(nearest(3.4 / 8, 4 / 8, 9, free), 39);
  // Nothing suitable within a line: say what was pressed and let it be refused.
  assert.equal(
    nearest(0.5, 0.5, 9, () => false),
    40,
  );
});

test("a refused move says whether it is ko or a stone with no liberties", () => {
  // White A8 and B9 hold the corner: Black A9 has nowhere to breathe.
  const corner = replay(9, [40, 9, 41, 1]);
  assert.equal(refusal(corner, 0), "liberties");
  // Black takes the ko at E5; White may not take straight back.
  const at = (name: string) => pointIndex(name, 9)!;
  const ko = replay(
    9,
    ["D5", "G5", "E6", "F6", "E4", "F4", "A1", "E5", "F5"].map(at),
  );
  assert.equal(ko.board[at("E5")], 0);
  assert.equal(refusal(ko, at("E5")), "ko");
});
