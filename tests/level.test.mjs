// The master ceiling: it must be the identity below the knee (so the mix's
// level and dynamics are untouched where the material actually sits), and it
// must never pass the ceiling above it. The numbers come from src/style.ts.

import test from 'node:test';
import assert from 'node:assert/strict';

import { ceilingAmplitude, ceilingCurve, shapeSample } from '../dist-test/levelMath.js';
import { MIX } from '../dist-test/style.js';

const shape = { ceiling: ceilingAmplitude(MIX.ceilingDb), knee: MIX.ceilingKnee };

test('the ceiling sits at the level the mix is limited to', () => {
  assert.ok(Math.abs(20 * Math.log10(shape.ceiling) - MIX.ceilingDb) < 1e-9);
  assert.ok(shape.ceiling < 1);
});

test('below the knee the curve is the identity, so the gain does not change', () => {
  for (let x = -MIX.ceilingKnee; x <= MIX.ceilingKnee; x += 0.01) {
    assert.equal(shapeSample(x, shape), x);
  }
});

test('no input reaches the ceiling, and the curve is monotonic', () => {
  let previous = -Infinity;
  for (let x = -1; x <= 1; x += 0.001) {
    const y = shapeSample(x, shape);
    assert.ok(Math.abs(y) < shape.ceiling, `|${y}| should stay under ${shape.ceiling}`);
    assert.ok(y > previous, 'the curve must not fold back');
    previous = y;
  }
});

test('the curve the shaper uses spans the shaper input range and ends at the ceiling', () => {
  const curve = ceilingCurve(shape);
  assert.ok(Math.abs(curve[0] + shapeSample(1, shape)) < 1e-6);
  assert.ok(Math.abs(curve[curve.length - 1] - shapeSample(1, shape)) < 1e-6);
  assert.ok(Math.abs(curve[curve.length - 1]) < shape.ceiling);
});

test('a peak of full scale is brought under the ceiling', () => {
  const shaped = shapeSample(1, shape);
  assert.ok(shaped < shape.ceiling);
  assert.ok(20 * Math.log10(shaped) < MIX.ceilingDb);
});
