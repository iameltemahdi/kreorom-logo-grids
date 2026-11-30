'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  ellipseToCurve, extractAnchors, extractHandles, extremaParameters, fitBezierCircle,
  fitBezierEllipse, fitCircle, fitEllipse, inflectionParameters, isStraight, pointAt, tangentAt,
} = require('../core/bezier-math.js');

function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} to be near ${expected}`);
}

const arch = {
  start: { x: 0, y: 0 }, c1: { x: 0, y: 100 }, c2: { x: 100, y: 100 }, end: { x: 100, y: 0 },
};

test('evaluates points and tangent directions for curves and linear segments', () => {
  assert.deepEqual(pointAt(arch, 0), arch.start);
  assert.deepEqual(pointAt(arch, 1), arch.end);
  assert.deepEqual(pointAt(arch, 0.5), { x: 50, y: 75 });
  assert.deepEqual(tangentAt(arch, 0.5), { x: 150, y: 0 });
  assert.deepEqual(tangentAt(arch, 1), { x: 0, y: -300 });
  const line = { start: arch.start, end: arch.end };
  assert.deepEqual(pointAt(line, 0.25), { x: 25, y: 0 });
  assert.deepEqual(tangentAt(line, 0), { x: 100, y: 0 });
  assert.equal(isStraight(line), true);
  assert.equal(isStraight(arch), false);
  assert.equal(isStraight({ ...line, c1: { x: -5, y: 0 } }), false);
});

test('finds interior derivative extrema and changes in concavity', () => {
  assert.deepEqual(extremaParameters(arch, 'x'), []);
  assert.deepEqual(extremaParameters(arch, 'y'), [0.5]);
  assert.deepEqual(inflectionParameters(arch), []);

  const s = {
    start: { x: 0, y: 0 }, c1: { x: 30, y: 100 }, c2: { x: 70, y: -100 }, end: { x: 100, y: 0 },
  };
  assert.deepEqual(inflectionParameters(s), [0.5]);
  const extremas = extremaParameters(s, 'y');
  assert.equal(extremas.length, 2);
  near(tangentAt(s, extremas[0]).y, 0);
  near(tangentAt(s, extremas[1]).y, 0);
});

test('extracts one anchor per joined node and flags distinct near-duplicate nodes', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 30, y: 0 };
  const c = { x: 30, y: 25 };
  const proximity = { x: 30.3, y: 25.2 };
  const path = { closed: true, segments: [{ start: a, end: b }, { start: b, end: c }, { start: c, end: a }] };
  const second = { closed: false, segments: [{ start: proximity, end: { x: 95, y: 5 } }] };

  const anchors = extractAnchors([path, second]);
  assert.equal(anchors.length, 5);
  assert.deepEqual(anchors.filter(anchor => anchor.duplicate).map(anchor => anchor.point), [c, proximity]);
  assert.deepEqual(anchors.map(anchor => anchor.count), [1, 1, 2, 2, 1]);
  assert.equal(extractAnchors(path).filter(anchor => anchor.duplicate).length, 0);
});

test('extracts control handles beyond the requested tolerance', () => {
  const flat = { start: arch.start, c1: { x: 0.2, y: 0.1 }, c2: arch.end, end: arch.end };
  assert.deepEqual(extractHandles([arch, flat]), [
    { anchor: arch.start, control: arch.c1 },
    { anchor: arch.end, control: arch.c2 },
  ]);
  assert.equal(extractHandles([arch, flat], 0.05).length, 3);
});

test('fits a circle to exact arc samples and rejects collinear or inconsistent data', () => {
  const center = { x: -15500, y: 7100 };
  const radius = 473;
  const points = [0.15, 0.38, 0.72, 0.9, 1.15].map(angle => ({
    x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle),
  }));

  const result = fitCircle(points, 1e-8);
  assert.ok(result);
  near(result.center.x, center.x);
  near(result.center.y, center.y);
  near(result.radius, radius);

  assert.equal(fitCircle([{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]), null);
  assert.equal(fitCircle([...points, { x: center.x + 350, y: center.y + 225 }], 0.1), null);
});

test('recovers a common circular trajectory from each cubic arc of a large circle', () => {
  const center = { x: 74, y: 114 };
  const radius = 600;
  const circle = ellipseToCurve({ center, radiusX: radius, radiusY: radius, rotation: 0.27 });
  assert.equal(circle.closed, true);

  for (const segment of circle.segments) {
    const result = fitBezierCircle(segment, 0.01);
    assert.ok(result);
    near(result.center.x, center.x);
    near(result.center.y, center.y);
    near(result.radius, radius);
    assert.ok(result.residual < radius * 0.0003);
  }

  assert.equal(fitBezierCircle(arch, 0.01), null);
});

test('recovers rotated ellipses from sampled points and quarter-ellipse cubic segments', () => {
  const ellipse = { center: { x: 135, y: -47 }, radiusX: 105, radiusY: 35, rotation: 0.61 };
  const { center, radiusX, radiusY, rotation } = ellipse;
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = index * Math.PI / 5;
    return {
      x: center.x + radiusX * Math.cos(angle) * Math.cos(rotation) - radiusY * Math.sin(angle) * Math.sin(rotation),
      y: center.y + radiusX * Math.cos(angle) * Math.sin(rotation) + radiusY * Math.sin(angle) * Math.cos(rotation),
    };
  });

  const { segments } = ellipseToCurve(ellipse);
  const fits = [fitEllipse(points, 1e-8), ...segments.map(segment => fitBezierEllipse(segment, 0.01))];

  for (const result of fits) {
    assert.ok(result);
    near(result.center.x, center.x);
    near(result.center.y, center.y);
    near(result.radiusX, radiusX);
    near(result.radiusY, radiusY);
    near(result.rotation, rotation);
  }

  assert.equal(fitBezierCircle(segments[0], 0.01), null);
  assert.equal(fitEllipse(points.slice(0, 4)), null);
});
