'use strict';

const PHI = (1 + Math.sqrt(5)) / 2;
const MAX_GRID_LINES = 20000;
const QUARTER_CIRCLE_HANDLE = (4 / 3) * Math.tan(Math.PI / 8);

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getBounds(points) {
  if (points.length === 0) return null;

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const { x, y } of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

function unionBounds(boundsArray) {
  const corners = [];

  for (const bounds of boundsArray) {
    if (!bounds) continue;
    corners.push(
      { x: bounds.x, y: bounds.y },
      { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    );
  }

  return getBounds(corners);
}

function expandBounds({ x, y, width, height }, padding) {
  return {
    x: x - padding,
    y: y - padding,
    width: width + 2 * padding,
    height: height + 2 * padding,
  };
}

function rectangleLines({ x, y, width, height }) {
  const corners = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];

  return corners.map((start, index) => ({ start, end: corners[(index + 1) % 4] }));
}

function intersectLines(a, b, epsilon = 1e-9) {
  const ax = a.end.x - a.start.x;
  const ay = a.end.y - a.start.y;
  const bx = b.end.x - b.start.x;
  const by = b.end.y - b.start.y;
  const determinant = ax * by - ay * bx;

  if (Math.abs(determinant) <= epsilon * Math.hypot(ax, ay) * Math.hypot(bx, by)) {
    return null;
  }

  const t = ((b.start.x - a.start.x) * by - (b.start.y - a.start.y) * bx) / determinant;
  return { x: a.start.x + t * ax, y: a.start.y + t * ay };
}

function clipLineToRange({ start, end }, bounds, low, high) {
  for (const [axis, min, span] of [['x', bounds.x, bounds.width], ['y', bounds.y, bounds.height]]) {
    const direction = end[axis] - start[axis];

    if (direction === 0) {
      if (start[axis] < min || start[axis] > min + span) return null;
      continue;
    }

    const t1 = (min - start[axis]) / direction;
    const t2 = (min + span - start[axis]) / direction;
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
    if (low >= high) return null;
  }

  function pointOnLine(t) {
    return {
      x: Math.max(bounds.x, Math.min(bounds.x + bounds.width, start.x + t * (end.x - start.x))),
      y: Math.max(bounds.y, Math.min(bounds.y + bounds.height, start.y + t * (end.y - start.y))),
    };
  }

  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  const first = pointOnLine(low);
  const last = pointOnLine(high);
  const rounding = 8 * Number.EPSILON * Math.max(
    1, Math.abs(first.x), Math.abs(first.y), Math.abs(last.x), Math.abs(last.y),
    bounds.width, bounds.height,
  );
  if (distance(first, last) <= rounding) return null;
  return { start: first, end: last };
}

function clipLine(line, bounds) {
  return clipLineToRange(line, bounds, 0, 1);
}

function clipInfiniteLine(line, bounds) {
  return clipLineToRange(line, bounds, -Infinity, Infinity);
}

function lineDuplicates(a, b, epsilon, sineTolerance) {
  const matchedEndpoints =
    (distance(a.start, b.start) <= epsilon && distance(a.end, b.end) <= epsilon) ||
    (distance(a.start, b.end) <= epsilon && distance(a.end, b.start) <= epsilon);

  if (matchedEndpoints) return true;
  if (sineTolerance === 0) return false;

  const ax = a.end.x - a.start.x;
  const ay = a.end.y - a.start.y;
  const bx = b.end.x - b.start.x;
  const by = b.end.y - b.start.y;
  const lengthA = Math.hypot(ax, ay);
  const lengthB = Math.hypot(bx, by);
  if (Math.abs(lengthA - lengthB) > epsilon + Math.min(lengthA, lengthB) * sineTolerance) {
    return false;
  }

  const midpointDelta = Math.hypot(
    (a.start.x + a.end.x - b.start.x - b.end.x) / 2,
    (a.start.y + a.end.y - b.start.y - b.end.y) / 2,
  );

  return midpointDelta <= epsilon &&
    Math.abs(ax * by - ay * bx) <= sineTolerance * lengthA * lengthB;
}

function dedupeLines(lines, epsilon = 0.5, angleToleranceDegrees = 0) {
  if (!Number.isFinite(epsilon) || epsilon < 0) {
    throw new RangeError('Line tolerance must be a nonnegative finite number.');
  }

  const cells = new Map();
  const unique = [];
  const sineTolerance = Math.sin(Math.PI * Math.min(90, Math.max(0, angleToleranceDegrees)) / 180);
  const neighbours = epsilon === 0 ? [0] : [-1, 0, 1];

  for (const line of lines) {
    const middleX = (line.start.x + line.end.x) / 2;
    const middleY = (line.start.y + line.end.y) / 2;
    const cellX = epsilon === 0 ? middleX : Math.floor(middleX / epsilon);
    const cellY = epsilon === 0 ? middleY : Math.floor(middleY / epsilon);

    const duplicate = neighbours.some(dx => neighbours.some(dy => {
      const bucket = cells.get(`${cellX + dx},${cellY + dy}`);
      return bucket?.some(existing => lineDuplicates(existing, line, epsilon, sineTolerance));
    }));

    if (duplicate) continue;

    const key = `${cellX},${cellY}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(line);
    unique.push(line);
  }

  return unique;
}

function validateGridBounds({ x, y, width, height }) {
  if (![x, y, width, height, x + width, y + height].every(Number.isFinite) ||
      width <= 0 || height <= 0) {
    throw new RangeError('A grid requires bounds with positive width and height.');
  }
}

function validateGridSize(size, estimatedLines) {
  if (!Number.isFinite(size) || size <= 0) {
    throw new RangeError('Grid size must be a positive number.');
  }

  if (estimatedLines > MAX_GRID_LINES) {
    throw new RangeError('Increase grid size to reduce the number of grid lines.');
  }
}

function squareGrid(bounds, size) {
  validateGridBounds(bounds);
  const columns = Math.floor(bounds.width / size + 1e-10);
  const rows = Math.floor(bounds.height / size + 1e-10);
  validateGridSize(size, columns + rows + 2);

  const lines = [];
  const { x, y, width, height } = bounds;

  for (let col = 0; col <= columns; col += 1) {
    const position = x + Math.min(width, col * size);
    lines.push({ start: { x: position, y }, end: { x: position, y: y + height } });
  }

  for (let row = 0; row <= rows; row += 1) {
    const position = y + Math.min(height, row * size);
    lines.push({ start: { x, y: position }, end: { x: x + width, y: position } });
  }

  return { lines, curves: [] };
}

function isometricGrid(bounds, size) {
  validateGridBounds(bounds);
  const { x, y, width, height } = bounds;
  const slope = Math.tan(Math.PI / 6);
  const interceptStep = 2 * slope * size;
  const columns = Math.floor(width / size + 1e-10);
  validateGridSize(size, columns + 1 + 2 * (Math.ceil((height + slope * width) / interceptStep) + 1));

  const lines = [];

  for (let column = 0; column <= columns; column += 1) {
    const position = x + Math.min(width, column * size);
    lines.push({ start: { x: position, y }, end: { x: position, y: y + height } });
  }

  for (const direction of [slope, -slope]) {
    const first = Math.ceil(-Math.max(0, direction * width) / interceptStep);
    const last = Math.floor((height - Math.min(0, direction * width)) / interceptStep);

    for (let index = first; index <= last; index += 1) {
      const offset = index * interceptStep;
      const line = clipLine({
        start: { x, y: y + offset },
        end: { x: x + width, y: y + offset + width * direction },
      }, bounds);

      if (line) lines.push(line);
    }
  }

  return { lines, curves: [] };
}

function hexagonVertices(center, radius, orientation = 'flat') {
  const half = radius / 2;
  const apothem = Math.sqrt(3) * half;
  const offsets = orientation === 'pointy'
    ? [[apothem, half], [0, radius], [-apothem, half], [-apothem, -half], [0, -radius], [apothem, -half]]
    : [[radius, 0], [half, apothem], [-half, apothem], [-radius, 0], [-half, -apothem], [half, -apothem]];

  return offsets.map(([dx, dy]) => ({ x: center.x + dx, y: center.y + dy }));
}

function hexagonGrid(bounds, radius, orientation = 'flat') {
  validateGridBounds(bounds);
  if (orientation !== 'flat' && orientation !== 'pointy') {
    throw new RangeError('Hexagon orientation must be flat or pointy.');
  }

  const { x, y, width, height } = bounds;
  const pointy = orientation === 'pointy';
  const primarySpan = pointy ? height : width;
  const secondarySpan = pointy ? width : height;
  const primaryStep = 1.5 * radius;
  const secondaryStep = Math.sqrt(3) * radius;
  const firstStrip = Math.ceil(-radius / primaryStep);
  const lastStrip = Math.floor((primarySpan + radius) / primaryStep);
  const stripCount = lastStrip - firstStrip + 1;
  const centersPerStrip = Math.ceil((secondarySpan + 2 * radius) / secondaryStep) + 1;
  validateGridSize(radius, 3 * stripCount * centersPerStrip);

  const lines = [];

  for (let strip = firstStrip; strip <= lastStrip; strip += 1) {
    const primary = strip * primaryStep;
    const stagger = strip * secondaryStep / 2;
    const first = Math.ceil((-radius - stagger) / secondaryStep);
    const last = Math.floor((secondarySpan + radius - stagger) / secondaryStep);

    for (let index = first; index <= last; index += 1) {
      const secondary = index * secondaryStep + stagger;
      const center = { x: x + (pointy ? secondary : primary), y: y + (pointy ? primary : secondary) };
      const vertices = hexagonVertices(center, radius, orientation);

      // Opposite edges are emitted by neighbouring hexagons.
      for (let side = 0; side < 3; side += 1) {
        const line = clipLine({ start: vertices[side], end: vertices[side + 1] }, bounds);
        if (line) lines.push(line);
      }
    }
  }

  return { lines, curves: [] };
}

function goldenRatioGrid(bounds, depth, spiral = false) {
  validateGridBounds(bounds);

  if (!Number.isInteger(depth) || depth < 1 || depth > 32) {
    throw new RangeError('Golden ratio depth must be an integer from 1 to 32.');
  }

  const portrait = bounds.height > bounds.width;
  const shortSide = Math.min(
    portrait ? bounds.width : bounds.height,
    (portrait ? bounds.height : bounds.width) / PHI,
  );
  const longSide = shortSide * PHI;
  const width = portrait ? shortSide : longSide;
  const height = portrait ? longSide : shortSide;
  const x = bounds.x + (bounds.width - width) / 2;
  const y = bounds.y + (bounds.height - height) / 2;
  const toCanvas = point => ({
    x: x + (portrait ? shortSide - point.y : point.x),
    y: y + (portrait ? point.x : point.y),
  });
  const lines = rectangleLines({ x, y, width, height });
  const squares = [];
  const segments = [];
  let left = 0;
  let top = 0;
  let right = longSide;
  let bottom = shortSide;
  let side = shortSide;

  for (let index = 0; index < depth; index += 1) {
    const direction = index % 4;
    const squareLeft = direction === 2 ? right - side : left;
    const squareTop = direction === 3 ? bottom - side : top;
    const corners = [
      { x: squareLeft, y: squareTop },
      { x: squareLeft + side, y: squareTop },
      { x: squareLeft + side, y: squareTop + side },
      { x: squareLeft, y: squareTop + side },
    ];
    const corner = offset => corners[(direction + offset) % 4];
    const divideStart = corner(1);
    const divideEnd = corner(2);
    lines.push({ start: toCanvas(divideStart), end: toCanvas(divideEnd) });
    squares.push(getBounds(corners.map(toCanvas)));

    if (spiral) {
      const start = corner(3);
      const end = divideStart;
      const c1 = {
        x: start.x + (corner(0).x - start.x) * QUARTER_CIRCLE_HANDLE,
        y: start.y + (corner(0).y - start.y) * QUARTER_CIRCLE_HANDLE,
      };
      const c2 = {
        x: end.x + (corner(0).x - end.x) * QUARTER_CIRCLE_HANDLE,
        y: end.y + (corner(0).y - end.y) * QUARTER_CIRCLE_HANDLE,
      };
      segments.push({ start: toCanvas(start), c1: toCanvas(c1), c2: toCanvas(c2), end: toCanvas(end) });
    }

    if (direction === 0) left += side;
    if (direction === 1) top += side;
    if (direction === 2) right -= side;
    if (direction === 3) bottom -= side;
    side /= PHI;
  }

  return { lines, curves: spiral ? [{ segments, closed: false }] : [], squares };
}

module.exports = {
  PHI,
  QUARTER_CIRCLE_HANDLE,
  clipInfiniteLine,
  clipLine,
  dedupeLines,
  distance,
  expandBounds,
  getBounds,
  goldenRatioGrid,
  hexagonGrid,
  hexagonVertices,
  intersectLines,
  isometricGrid,
  rectangleLines,
  squareGrid,
  unionBounds,
};
