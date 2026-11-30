'use strict';

const { QUARTER_CIRCLE_HANDLE, distance, getBounds, intersectLines } = require('./geometry.js');

const JOIN_TOLERANCE = 1e-7;
const CUBIC_ARC_RELATIVE_ERROR = 0.0003;

function pointAt({ start, c1, c2, end }, t) {
  if (!c1 && !c2) return { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) };

  const first = c1 ?? start;
  const second = c2 ?? end;
  const s = 1 - t;
  const startWeight = s * s * s;
  const firstWeight = 3 * s * s * t;
  const secondWeight = 3 * s * t * t;
  const endWeight = t * t * t;
  return {
    x: startWeight * start.x + firstWeight * first.x + secondWeight * second.x + endWeight * end.x,
    y: startWeight * start.y + firstWeight * first.y + secondWeight * second.y + endWeight * end.y,
  };
}

function tangentAt({ start, c1, c2, end }, t) {
  if (!c1 && !c2) return { x: end.x - start.x, y: end.y - start.y };

  const first = c1 ?? start;
  const second = c2 ?? end;
  const s = 1 - t;
  const startWeight = 3 * s * s;
  const middleWeight = 6 * s * t;
  const endWeight = 3 * t * t;
  return {
    x: startWeight * (first.x - start.x) + middleWeight * (second.x - first.x) + endWeight * (end.x - second.x),
    y: startWeight * (first.y - start.y) + middleWeight * (second.y - first.y) + endWeight * (end.y - second.y),
  };
}

function isStraight({ start, c1, c2, end }, epsilon = 0.5) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const first = c1 ?? start;
  const second = c2 ?? end;

  if (length <= Number.EPSILON) {
    return distance(first, start) <= epsilon && distance(second, end) <= epsilon;
  }

  return [first, second].every(point => {
    const x = point.x - start.x;
    const y = point.y - start.y;
    const projection = (x * dx + y * dy) / length;
    return Math.abs(x * dy - y * dx) / length <= epsilon &&
      projection >= -epsilon && projection <= length + epsilon;
  });
}

function polynomial({ start, c1, c2, end }, axis) {
  if (!c1 && !c2) return [0, 0, end[axis] - start[axis]];

  const firstControl = c1 ?? start;
  const secondControl = c2 ?? end;
  const first = firstControl[axis] - start[axis];
  const middle = secondControl[axis] - firstControl[axis];
  const last = end[axis] - secondControl[axis];
  return [first - 2 * middle + last, 3 * (middle - first), 3 * first];
}

function interiorRoots(a, b, c) {
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (scale === 0) return [];

  a /= scale;
  b /= scale;
  c /= scale;

  const epsilon = 1e-12;
  let roots;

  if (Math.abs(a) < epsilon) {
    roots = Math.abs(b) < epsilon ? [] : [-c / b];
  } else {
    const determinant = b * b - 4 * a * c;

    if (determinant < -epsilon) {
      roots = [];
    } else if (determinant <= epsilon) {
      roots = [-b / (2 * a)];
    } else {
      const q = -(b + Math.sign(b || 1) * Math.sqrt(determinant)) / 2;
      roots = [q / a, c / q];
    }
  }

  return roots.filter(root => root > epsilon && root < 1 - epsilon).sort((a, b) => a - b);
}

function extremaParameters(segment, axis) {
  if (axis !== 'x' && axis !== 'y') throw new RangeError('A Bézier axis must be x or y.');
  const [a, b, c] = polynomial(segment, axis);
  return interiorRoots(3 * a, 2 * b, c);
}

function inflectionParameters(segment) {
  const [ax, bx, cx] = polynomial(segment, 'x');
  const [ay, by, cy] = polynomial(segment, 'y');
  return interiorRoots(
    -3 * (ax * by - ay * bx),
    3 * (cx * ay - cy * ax),
    cx * by - cy * bx,
  );
}

function asPaths(input) {
  if (!Array.isArray(input)) return [input];
  if (input.length === 0 || 'segments' in input[0]) return input;
  return [{ segments: input, closed: false }];
}

function extractAnchors(input, epsilon = 0.5) {
  if (!Number.isFinite(epsilon) || epsilon < 0) {
    throw new RangeError('Anchor tolerance must be a nonnegative finite number.');
  }

  const anchors = [];

  for (const { segments, closed } of asPaths(input)) {
    for (const [index, segment] of segments.entries()) {
      const previous = segments[index - 1];
      if (!previous || distance(previous.end, segment.start) > JOIN_TOLERANCE) {
        anchors.push({ point: segment.start, duplicate: false, count: 1 });
      }

      const isClosingAnchor = closed && index === segments.length - 1 &&
        distance(segment.end, segments[0].start) <= JOIN_TOLERANCE;
      if (!isClosingAnchor) anchors.push({ point: segment.end, duplicate: false, count: 1 });
    }
  }

  const cells = new Map();
  const neighbours = epsilon === 0 ? [0] : [-1, 0, 1];

  for (const anchor of anchors) {
    const { x, y } = anchor.point;
    const cellX = epsilon === 0 ? x : Math.floor(x / epsilon);
    const cellY = epsilon === 0 ? y : Math.floor(y / epsilon);

    for (const dx of neighbours) {
      for (const dy of neighbours) {
        for (const other of cells.get(`${cellX + dx},${cellY + dy}`) ?? []) {
          if (distance(anchor.point, other.point) > epsilon) continue;
          anchor.duplicate = true;
          other.duplicate = true;
          anchor.count += 1;
          other.count += 1;
        }
      }
    }

    const key = `${cellX},${cellY}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(anchor);
  }

  return anchors;
}

function extractHandles(input, epsilon = 0.5) {
  const handles = [];

  for (const { segments } of asPaths(input)) {
    for (const { start, c1, c2, end } of segments) {
      if (c1 && distance(start, c1) > epsilon) handles.push({ anchor: start, control: c1 });
      if (c2 && distance(end, c2) > epsilon) handles.push({ anchor: end, control: c2 });
    }
  }

  return handles;
}

function normaliseSamples(points) {
  const bounds = getBounds(points);
  const scale = Math.max(bounds.width, bounds.height);
  if (scale <= Number.EPSILON || !Number.isFinite(scale)) return null;

  const origin = { x: bounds.x, y: bounds.y };
  const sum = points.reduce((acc, point) => ({
    x: acc.x + (point.x - origin.x) / points.length,
    y: acc.y + (point.y - origin.y) / points.length,
  }), { x: 0, y: 0 });
  const mean = { x: origin.x + sum.x, y: origin.y + sum.y };

  return {
    mean,
    scale,
    samples: points.map(({ x, y }) => ({ x: (x - mean.x) / scale, y: (y - mean.y) / scale })),
  };
}

function validateFitTolerance(tolerance) {
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError('Fit tolerance must be a nonnegative finite number.');
  }
}

function circleCandidate(points) {
  if (points.length < 3) return null;
  const normalised = normaliseSamples(points);
  if (!normalised) return null;

  const { mean, scale, samples } = normalised;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  let xz = 0;
  let yz = 0;

  for (const { x, y } of samples) {
    const z = x * x + y * y;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * z;
    yz += y * z;
  }

  const determinant = xx * yy - xy * xy;
  if (determinant <= 1e-12 * (xx + yy) ** 2) return null;

  const x = (yy * xz - xy * yz) / (2 * determinant);
  const y = (xx * yz - xy * xz) / (2 * determinant);
  const center = { x: mean.x + scale * x, y: mean.y + scale * y };
  const radius = scale * Math.sqrt((xx + yy) / points.length + x * x + y * y);
  const residual = points.reduce((largest, point) => Math.max(
    largest, Math.abs(distance(center, point) - radius),
  ), 0);

  return { center, radius, residual };
}

function fitCircle(points, tolerance = 0.5) {
  validateFitTolerance(tolerance);
  const result = circleCandidate(points);
  return result && result.residual <= tolerance ? result : null;
}

function arcSamples(segment) {
  return Array.from({ length: 9 }, (_, index) => pointAt(segment, index / 8));
}

function fitBezierCircle(segment, tolerance = 0.5) {
  validateFitTolerance(tolerance);
  if (isStraight(segment, JOIN_TOLERANCE)) return null;

  const samples = arcSamples(segment);
  const quarter = quarterEllipse(segment);
  if (quarter && Math.abs(quarter.radiusX - quarter.radiusY) <= quarter.radiusX * 1e-7) {
    const radius = (quarter.radiusX + quarter.radiusY) / 2;
    const residual = samples.reduce((largest, point) => Math.max(
      largest, Math.abs(distance(quarter.center, point) - radius),
    ), 0);
    if (residual <= Math.max(tolerance, radius * CUBIC_ARC_RELATIVE_ERROR)) {
      return { center: quarter.center, radius, residual };
    }
  }

  return fitCircle(samples, tolerance);
}

function solveLinearSystem(matrix) {
  const size = matrix.length;

  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) {
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
    }

    if (Math.abs(matrix[pivot][col]) < 1e-12) return null;
    [matrix[pivot], matrix[col]] = [matrix[col], matrix[pivot]];
    const divisor = matrix[col][col];

    for (let entry = col; entry <= size; entry += 1) {
      matrix[col][entry] /= divisor;
    }

    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = matrix[row][col];
      for (let entry = col; entry <= size; entry += 1) {
        matrix[row][entry] -= factor * matrix[col][entry];
      }
    }
  }

  return matrix.map(row => row[size]);
}

function ellipseFromShapeMatrix(center, xx, xy, yy) {
  const middle = (xx + yy) / 2;
  const halfSpan = Math.hypot((xx - yy) / 2, xy);
  const major = middle + halfSpan;
  const minor = (xx * yy - xy * xy) / major;
  if (!(major > 0 && minor > 0)) return null;

  return {
    center,
    radiusX: Math.sqrt(major),
    radiusY: Math.sqrt(minor),
    rotation: Math.atan2(2 * xy, xx - yy) / 2,
  };
}

function ellipseResidual(points, { center, radiusX, radiusY, rotation }) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);

  return points.reduce((largest, point) => {
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    const scaledDistance = Math.hypot(
      (dx * cos + dy * sin) / radiusX,
      (dy * cos - dx * sin) / radiusY,
    );
    const residual = scaledDistance > 0
      ? Math.hypot(dx, dy) * Math.abs(1 - 1 / scaledDistance)
      : radiusY;
    return Math.max(largest, residual);
  }, 0);
}

function ellipseCandidate(points) {
  if (points.length < 5) return null;
  const normalised = normaliseSamples(points);
  if (!normalised) return null;

  const { mean, scale, samples } = normalised;
  const matrix = Array.from({ length: 5 }, () => Array(6).fill(0));

  // Fit x², xy, y², x and y terms against the constant 1 in centred coordinates.
  for (const { x, y } of samples) {
    const terms = [x * x, x * y, y * y, x, y];
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        matrix[row][col] += terms[row] * terms[col];
      }
      matrix[row][5] += terms[row];
    }
  }

  const terms = solveLinearSystem(matrix);
  if (!terms) return null;

  const [a, b, c, d, e] = terms;
  const cross = b / 2;
  const determinant = a * c - cross * cross;
  if (a <= 0 || c <= 0 || determinant <= 0) return null;

  const x = (cross * e - c * d) / (2 * determinant);
  const y = (cross * d - a * e) / (2 * determinant);
  const center = { x: mean.x + x * scale, y: mean.y + y * scale };
  const constant = 1 - (d * x + e * y) / 2;
  const factor = constant * scale * scale / determinant;
  const ellipse = ellipseFromShapeMatrix(center, factor * c, -factor * cross, factor * a);
  if (!ellipse) return null;

  return { ...ellipse, residual: ellipseResidual(points, ellipse) };
}

function fitEllipse(points, tolerance = 0.5) {
  validateFitTolerance(tolerance);
  const result = ellipseCandidate(points);
  return result && result.residual <= tolerance ? result : null;
}

function quarterEllipse({ start, c1, c2, end }) {
  if (!c1 || !c2) return null;

  const corner = intersectLines({ start, end: c1 }, { start: end, end: c2 });
  if (!corner) return null;

  const startRay = { x: corner.x - start.x, y: corner.y - start.y };
  const endRay = { x: corner.x - end.x, y: corner.y - end.y };
  const expectedStartHandle = {
    x: start.x + startRay.x * QUARTER_CIRCLE_HANDLE,
    y: start.y + startRay.y * QUARTER_CIRCLE_HANDLE,
  };
  const expectedEndHandle = {
    x: end.x + endRay.x * QUARTER_CIRCLE_HANDLE,
    y: end.y + endRay.y * QUARTER_CIRCLE_HANDLE,
  };

  if (distance(c1, expectedStartHandle) > distance(start, corner) * 1e-5 ||
      distance(c2, expectedEndHandle) > distance(end, corner) * 1e-5) {
    return null;
  }

  const center = { x: start.x + end.x - corner.x, y: start.y + end.y - corner.y };
  return ellipseFromShapeMatrix(
    center,
    startRay.x * startRay.x + endRay.x * endRay.x,
    startRay.x * startRay.y + endRay.x * endRay.y,
    startRay.y * startRay.y + endRay.y * endRay.y,
  );
}

function fitBezierEllipse(segment, tolerance = 0.5) {
  validateFitTolerance(tolerance);
  if (isStraight(segment, JOIN_TOLERANCE)) return null;
  const samples = arcSamples(segment);
  const quarter = quarterEllipse(segment);
  if (quarter) {
    const residual = ellipseResidual(samples, quarter);
    if (residual <= Math.max(tolerance, quarter.radiusX * CUBIC_ARC_RELATIVE_ERROR)) {
      return { ...quarter, residual };
    }
  }

  return fitEllipse(samples, tolerance);
}

function ellipseToCurve({ center, radiusX, radiusY, rotation = 0 }) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const toCanvas = (x, y) => ({
    x: center.x + x * radiusX * cos - y * radiusY * sin,
    y: center.y + x * radiusX * sin + y * radiusY * cos,
  });
  const endpoints = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const segments = endpoints.map(([x1, y1], index) => {
    const [x2, y2] = endpoints[(index + 1) % endpoints.length];
    return {
      start: toCanvas(x1, y1),
      c1: toCanvas(x1 - y1 * QUARTER_CIRCLE_HANDLE, y1 + x1 * QUARTER_CIRCLE_HANDLE),
      c2: toCanvas(x2 + y2 * QUARTER_CIRCLE_HANDLE, y2 - x2 * QUARTER_CIRCLE_HANDLE),
      end: toCanvas(x2, y2),
    };
  });

  return { segments, closed: true };
}

module.exports = {
  ellipseToCurve,
  extractAnchors,
  extractHandles,
  extremaParameters,
  fitBezierCircle,
  fitBezierEllipse,
  fitCircle,
  fitEllipse,
  inflectionParameters,
  isStraight,
  pointAt,
  tangentAt,
};
