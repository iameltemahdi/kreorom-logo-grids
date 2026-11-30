'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  PHI, clipInfiniteLine, clipLine, dedupeLines, distance, expandBounds, getBounds,
  goldenRatioGrid, hexagonGrid, hexagonVertices, intersectLines, isometricGrid,
  squareGrid, unionBounds,
} = require('../core/geometry.js');

function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} to be near ${expected}`);
}

function line(x1, y1, x2, y2) {
  return { start: { x: x1, y: y1 }, end: { x: x2, y: y2 } };
}

function contains(bounds, { x, y }) {
  return x >= bounds.x - 1e-8 && x <= bounds.x + bounds.width + 1e-8 &&
    y >= bounds.y - 1e-8 && y <= bounds.y + bounds.height + 1e-8;
}

test('builds, unions and pads bounds from points at arbitrary canvas coordinates', () => {
  assert.equal(getBounds([]), null);
  const bounds = getBounds([{ x: -15, y: 5 }, { x: 12, y: -8 }, { x: 1, y: 9 }]);
  assert.deepEqual(bounds, { x: -15, y: -8, width: 27, height: 17 });
  assert.deepEqual(expandBounds(bounds, 4), { x: -19, y: -12, width: 35, height: 25 });
  assert.deepEqual(unionBounds([bounds, null, { x: 40, y: 1, width: 2, height: 3 }]), {
    x: -15, y: -8, width: 57, height: 17,
  });
});

test('clips finite segments and extends supporting lines to the canvas boundary', () => {
  const bounds = { x: 10, y: 20, width: 100, height: 70 };
  assert.deepEqual(clipLine(line(0, 32, 50, 32), bounds), line(10, 32, 50, 32));
  assert.deepEqual(clipInfiniteLine(line(0, 32, 50, 32), bounds), line(10, 32, 110, 32));
  assert.deepEqual(clipLine(line(50, -50, 50, 100), bounds), line(50, 20, 50, 90));
  assert.deepEqual(clipLine(line(110, 20, 10, 20), bounds), line(110, 20, 10, 20));
  assert.equal(clipLine(line(0, 1, 0, 99), bounds), null);
  assert.equal(clipLine(line(0, 10, 10, 20), bounds), null);
  assert.equal(clipInfiniteLine(line(10, 20, 10, 20), bounds), null);
  assert.deepEqual(intersectLines(line(2, 2, 4, 4), line(0, 10, 10, 0)), { x: 5, y: 5 });
  assert.equal(intersectLines(line(0, 0, 3, 3), line(4, 4, 5, 5)), null);
});

test('deduplicates reversed and nearby lines while preserving distinct geometry', () => {
  const original = line(-10, 0, 10, 0);
  const reversed = line(10, 0, -10, 0);
  const nearby = line(-9.95, 0.25, 9.95, 0.25);
  const separate = line(-10, 0.65, 10, 0.65);
  const extension = line(-10, 0, 20, 0);
  assert.deepEqual(dedupeLines([original, reversed, nearby, separate, extension]), [
    original, separate, extension,
  ]);
  assert.deepEqual(dedupeLines([original, reversed, nearby], 0), [original, nearby]);
});

test('groups nearby orientations only when the lines occupy the same position', () => {
  const reference = line(-50, 0, 50, 0);
  const rotated = line(-50, -1, 50, 1);
  const offset = line(-50, 0.75, 50, 0.75);
  assert.deepEqual(dedupeLines([reference, rotated, offset], 0.5, 1.5), [reference, offset]);
  assert.deepEqual(dedupeLines([reference, rotated], 0.5, 0.5), [reference, rotated]);
});

test('draws a square lattice at exact increments in both axes', () => {
  const bounds = { x: 5, y: -4, width: 30, height: 36 };
  const output = squareGrid(bounds, 10);
  assert.deepEqual(output.lines, [
    line(5, -4, 5, 32), line(15, -4, 15, 32), line(25, -4, 25, 32), line(35, -4, 35, 32),
    line(5, -4, 35, -4), line(5, 6, 35, 6), line(5, 16, 35, 16), line(5, 26, 35, 26),
  ]);
  assert.deepEqual(output.curves, []);
  assert.throws(() => squareGrid(bounds, 0), RangeError);
});

test('isometric diagonals cross one another on verticals at 30 and 150 degrees', () => {
  const bounds = { x: -30, y: 20, width: 90, height: 65 };
  const size = 15;
  const { lines } = isometricGrid(bounds, size);
  const rising = [];
  const falling = [];
  let columns = 0;

  for (const segment of lines) {
    assert.ok(contains(bounds, segment.start));
    assert.ok(contains(bounds, segment.end));
    const dx = segment.end.x - segment.start.x;
    const dy = segment.end.y - segment.start.y;

    if (dx === 0) {
      columns += 1;
      near((segment.start.x - bounds.x) % size, 0);
    } else {
      near(Math.abs(dy / dx), Math.tan(Math.PI / 6));
      (dy > 0 ? rising : falling).push(segment);
    }
  }

  assert.equal(columns, 7);
  assert.ok(rising.length > 0 && falling.length > 0);

  for (const a of rising) {
    for (const b of falling) {
      const crossing = intersectLines(a, b);
      if (!contains(bounds, crossing)) continue;
      const column = (crossing.x - bounds.x) / size;
      near(column, Math.round(column));
    }
  }
});

test('hexagon vertices have equal sides and the selected tip orientation', () => {
  const center = { x: 14, y: -9 };
  const radius = 12;

  for (const orientation of ['flat', 'pointy']) {
    const vertices = hexagonVertices(center, radius, orientation);
    assert.equal(vertices.length, 6);

    for (const [index, vertex] of vertices.entries()) {
      const next = vertices[(index + 1) % 6];
      near(distance(center, vertex), radius);
      near(distance(vertex, next), radius);
    }

    assert.ok(vertices.some(vertex => orientation === 'flat'
      ? vertex.x === center.x + radius && vertex.y === center.y
      : vertex.x === center.x && vertex.y === center.y + radius));
  }
});

test('hexagonal tessellations share interior vertices and emit each edge once', () => {
  const bounds = { x: 5, y: 3, width: 100, height: 88 };

  for (const orientation of ['flat', 'pointy']) {
    const { lines } = hexagonGrid(bounds, 10, orientation);
    const degrees = new Map();
    assert.equal(lines.length, dedupeLines(lines, 1e-8).length);

    for (const { start, end } of lines) {
      assert.ok(distance(start, end) > 1e-8);

      for (const point of [start, end]) {
        assert.ok(contains(bounds, point));
        if (!contains(expandBounds(bounds, -1e-7), point)) continue;
        const key = `${point.x.toFixed(7)},${point.y.toFixed(7)}`;
        degrees.set(key, (degrees.get(key) ?? 0) + 1);
      }
    }

    assert.ok(degrees.size > 10);
    assert.ok([...degrees.values()].every(degree => degree === 3));
  }
});

test('golden ratio recursion fits rotated or landscape bounds and creates connected spiral arcs', () => {
  const depth = 12;

  for (const bounds of [
    { x: -40, y: 50, width: 220, height: 105 },
    { x: 300, y: -80, width: 104, height: 221 },
  ]) {
    const { lines, squares, curves } = goldenRatioGrid(bounds, depth, true);
    const fittedBounds = getBounds(lines.slice(0, 4).flatMap(segment => [segment.start, segment.end]));
    near(Math.max(fittedBounds.width, fittedBounds.height) / Math.min(fittedBounds.width, fittedBounds.height), PHI);
    assert.equal(lines.length, depth + 4);
    assert.equal(squares.length, depth);
    assert.equal(curves.length, 1);
    assert.equal(curves[0].segments.length, depth);
    assert.equal(curves[0].closed, false);

    for (const [index, square] of squares.entries()) {
      near(square.height, square.width);
      if (index > 0) near(squares[index - 1].width / square.width, PHI);
    }

    for (const [index, segment] of curves[0].segments.entries()) {
      assert.ok([segment.start, segment.c1, segment.c2, segment.end].every(point => contains(bounds, point)));
      if (index === 0) continue;
      const previous = curves[0].segments[index - 1];
      near(distance(previous.end, segment.start), 0);
      const u = { x: previous.end.x - previous.c2.x, y: previous.end.y - previous.c2.y };
      const v = { x: segment.c1.x - segment.start.x, y: segment.c1.y - segment.start.y };
      near(u.x * v.y - u.y * v.x, 0);
      assert.ok(u.x * v.x + u.y * v.y > 0);
    }

    assert.deepEqual(goldenRatioGrid(bounds, 4).curves, []);
  }
});
