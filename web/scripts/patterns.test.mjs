import assert from "node:assert/strict";
import test from "node:test";
import { patternCycle } from "../app/sand/resonance.ts";

test("the opening starts moving on its first tick", () => {
  const cycle = patternCycle();
  assert.equal(cycle.holding, false);
  cycle.advance(32);
  assert.ok(cycle.blend[1] > 0);
  cycle.advance(32_000 - 32);
  assert.deepEqual([...cycle.blend], [0, 1, 0, 0]);
  assert.equal(cycle.holding, true);
});

test("each pattern holds for 12 seconds, then blends into its neighbour over 32 seconds", () => {
  const cycle = patternCycle();
  cycle.change(0, true);
  const { blend, advance } = cycle;
  for (let i = 0; i < 4; i++) {
    const current = [0, 0, 0, 0];
    current[i] = 1;
    const next = (i + 1) % 4;
    assert.deepEqual([...blend], current);
    assert.equal(cycle.holding, true);
    advance(12_000);
    assert.equal(cycle.holding, true);
    assert.deepEqual([...blend], current);
    advance(16_000);
    assert.equal(cycle.holding, false);
    assert.equal(blend[i], 0.5);
    assert.equal(blend[next], 0.5);
    advance(16_000);
    assert.equal(blend[next], 1);
  }
});

test("a manual change skips the wait, keeps the current mixture and holds on arrival", () => {
  const cycle = patternCycle();
  cycle.change(0, true);
  cycle.advance(4_000);
  cycle.change(1, false);
  assert.equal(cycle.holding, false);
  cycle.advance(1_600);
  assert.deepEqual([...cycle.blend], [0.5, 0.5, 0, 0]);
  cycle.change(1, false);
  assert.deepEqual([...cycle.blend], [0.5, 0.5, 0, 0]);
  cycle.advance(3_200);
  assert.equal(cycle.manual, false);
  assert.equal(cycle.holding, true);
  assert.deepEqual([...cycle.blend], [0, 0, 1, 0]);
  cycle.advance(12_000);
  assert.deepEqual([...cycle.blend], [0, 0, 1, 0]);
  cycle.change(-1, true);
  assert.equal(cycle.holding, true);
  assert.deepEqual([...cycle.blend], [0, 1, 0, 0]);
});
