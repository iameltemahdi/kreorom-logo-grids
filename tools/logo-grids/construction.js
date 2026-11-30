'use strict';

const {
  clipInfiniteLine, dedupeLines, distance, expandBounds, getBounds, unionBounds,
} = require('../../core/geometry.js');
const {
  ellipseToCurve, extractAnchors, extractHandles, extremaParameters, fitBezierCircle,
  fitBezierEllipse, inflectionParameters, isStraight, pointAt, tangentAt,
} = require('../../core/bezier-math.js');
const { palette, px } = require('../../core/theme.js');

const name = 'Construction Grids';
const epsilon = 0.5;
const diagnosticColour = '#C2410C';
const elements = [
  ['horizontal', 'Horizontals'], ['vertical', 'Verticals'], ['diagonal', 'Diagonals'],
  ['circles', 'Circular trajectories'], ['anchors', 'Anchors'], ['handles', 'Handles'],
  ['outlines', 'Outlines'], ['spacing', 'Spacing'],
];
const styleTargets = [
  ['anchor', 'Anchors', 'Marker size (px)', 30], ['handle', 'Handles', 'Marker size (px)', 30],
  ['outline', 'Outlines', 'Dash length (pt)', 16], ['grid', 'Gridlines', 'Extension (px)', 192],
  ['circle', 'Circular trajectories', 'Dash length (pt)', 16],
];

const defaults = Object.freeze({
  horizontal: true, vertical: true, diagonal: true, circles: true,
  anchors: false, handles: false, outlines: true, spacing: false,
  styleTarget: 'anchor', clean: false,
  curveHorizontal: true, curveVertical: true, curveDiagonal: false,
  diagonalTolerance: 1, circleSensitivity: 50, outside: true,
  anchorFill: true, anchorFillColour: palette.white, anchorStroke: palette.ink, anchorWeight: 1, anchorSize: 11,
  handleFill: true, handleFillColour: palette.white, handleStroke: palette.ink, handleWeight: 1, handleSize: 6,
  outlineFill: false, outlineFillColour: palette.white, outlineStroke: palette.ink, outlineWeight: 1, outlineSize: 0,
  gridStroke: palette.grey, gridWeight: 0.65, gridSize: 24,
  circleFill: false, circleFillColour: palette.white, circleStroke: palette.grey, circleWeight: 0.65, circleSize: 4,
});

function sections(settings = defaults) {
  const [target, , sizeLabel, maxSize] = styleTargets.find(([key]) => key === settings.styleTarget) ?? styleTargets[0];
  const styleControls = [{
    key: 'styleTarget', label: 'Element style', type: 'select',
    options: styleTargets.map(([value, label]) => ({ label, value })),
  }];
  if (target !== 'grid') {
    styleControls.push({ key: `${target}Fill`, label: 'Enable fill', type: 'checkbox' });
    if (settings[`${target}Fill`]) {
      styleControls.push({ key: `${target}FillColour`, label: 'Fill colour', type: 'colour' });
    }
  }
  styleControls.push(
    { key: `${target}Stroke`, label: 'Stroke colour', type: 'colour' },
    { key: `${target}Weight`, label: 'Stroke weight (pt)', type: 'number', min: 0.1, max: 6, step: 0.05 },
    { key: `${target}Size`, label: sizeLabel, type: 'number', min: target === 'anchor' || target === 'handle' ? 2 : 0,
      max: maxSize, step: 1 },
  );

  return [
    { title: 'Elements', controls: [
      ...elements.map(([key, label]) => ({ key, label, type: 'checkbox' })),
      { key: 'clean', label: 'Clean preview', type: 'checkbox' },
    ] },
    { title: 'Customize', controls: styleControls },
    { title: 'Preferences', controls: [
      { key: 'curveHorizontal', label: 'Horizontal', type: 'checkbox', group: 'Gridlines for curves' },
      { key: 'curveVertical', label: 'Vertical', type: 'checkbox', group: 'Gridlines for curves' },
      { key: 'curveDiagonal', label: 'Diagonal', type: 'checkbox', group: 'Gridlines for curves' },
      { key: 'diagonalTolerance', label: 'Diagonal angle tolerance (°)', type: 'number', min: 0.5, max: 5, step: 0.1 },
      { key: 'circleSensitivity', label: 'Circle size detection (%)', type: 'number', min: 0, max: 100, step: 1 },
      { key: 'outside', label: 'Spacing markers outside artwork', type: 'checkbox' },
    ] },
  ];
}

function styleFor(settings, target, dpi) {
  const style = {
    stroke: settings[`${target}Stroke`],
    fill: settings[`${target}Fill`] ? settings[`${target}FillColour`] : null,
    width: px(settings[`${target}Weight`], 'pt', dpi),
  };
  const size = settings[`${target}Size`];
  if ((target === 'circle' || target === 'outline') && size > 0) {
    const length = px(size, 'pt', dpi);
    style.dash = [length, length * 0.75];
  }
  return style;
}

function collectPaths(sources) {
  return sources.flatMap(source => [
    ...(source.subpaths ?? []).filter(path => path.segments.length),
    ...collectPaths(source.children ?? []),
  ]);
}

function pathBounds(path) {
  return getBounds(path.segments.flatMap(segment => [
    segment.start, segment.end,
    ...extremaParameters(segment, 'x').map(t => pointAt(segment, t)),
    ...extremaParameters(segment, 'y').map(t => pointAt(segment, t)),
  ]));
}

function line(start, end, style) {
  return { type: 'line', start, end, style };
}

function constructionLines(paths, bounds, frame, settings, style) {
  if (!settings.horizontal && !settings.vertical && !settings.diagonal) return [];
  const horizontal = [];
  const vertical = [];
  const diagonal = [];
  const addHorizontal = y => horizontal.push(line({ x: frame.x, y }, { x: frame.x + frame.width, y }, style));
  const addVertical = x => vertical.push(line({ x, y: frame.y }, { x, y: frame.y + frame.height }, style));
  function addDiagonal(start, vector) {
    const length = Math.hypot(vector.x, vector.y);
    if (length < 1e-9 || Math.min(Math.abs(vector.x), Math.abs(vector.y)) / length < 1e-4) return;
    const clipped = clipInfiniteLine({ start, end: { x: start.x + vector.x, y: start.y + vector.y } }, frame);
    if (clipped) diagonal.push({ type: 'line', ...clipped, style });
  }

  for (const path of paths) {
    const { segments, closed } = path;
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const { start, end } = segment;
      const previous = segments[i - 1] ?? (closed ? segments.at(-1) : null);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      if (settings.horizontal && isAnchorExtremum(start, previous, segment, 'y', bounds)) addHorizontal(start.y);
      if (settings.vertical && isAnchorExtremum(start, previous, segment, 'x', bounds)) addVertical(start.x);
      if (!closed && i === segments.length - 1) {
        if (settings.horizontal && isAnchorExtremum(end, segment, null, 'y', bounds)) addHorizontal(end.y);
        if (settings.vertical && isAnchorExtremum(end, segment, null, 'x', bounds)) addVertical(end.x);
      }

      if (isStraight(segment, epsilon)) {
        if (Math.hypot(dx, dy) <= epsilon) continue;
        if (Math.abs(dy) <= epsilon) {
          if (settings.horizontal) addHorizontal(start.y);
        } else if (Math.abs(dx) <= epsilon) {
          if (settings.vertical) addVertical(start.x);
        } else if (settings.diagonal) {
          addDiagonal(start, { x: dx, y: dy });
        }
        continue;
      }

      if (settings.horizontal && settings.curveHorizontal) {
        for (const t of extremaParameters(segment, 'y')) addHorizontal(pointAt(segment, t).y);
      }
      if (settings.vertical && settings.curveVertical) {
        for (const t of extremaParameters(segment, 'x')) addVertical(pointAt(segment, t).x);
      }
      if (settings.diagonal && settings.curveDiagonal) {
        for (const t of [0, ...inflectionParameters(segment), 1]) {
          addDiagonal(pointAt(segment, t), tangentAt(segment, t));
        }
      }
    }
  }
  const tolerance = settings.clean ? 1.5 : epsilon;
  return dedupeLines([...horizontal, ...vertical, ...diagonal], tolerance, settings.diagonalTolerance);
}

function isAnchorExtremum(point, previous, next, axis, bounds) {
  const min = bounds[axis];
  const max = min + bounds[axis === 'x' ? 'width' : 'height'];
  if (Math.abs(point[axis] - min) < 1e-6 || Math.abs(point[axis] - max) < 1e-6) return true;
  if (!previous || !next) return false;
  const before = [previous.c2, previous.c1, previous.start].find(candidate => candidate && Math.abs(candidate[axis] - point[axis]) > 1e-6);
  const after = [next.c1, next.c2, next.end].find(candidate => candidate && Math.abs(candidate[axis] - point[axis]) > 1e-6);
  return Boolean(before && after && (before[axis] - point[axis]) * (after[axis] - point[axis]) > 0);
}

function mark(point, size, type, style) {
  const half = size / 2;
  return { type, bounds: { x: point.x - half, y: point.y - half, width: size, height: size }, style };
}

function circularTrajectories(paths, bounds, sensitivity, style) {
  const strength = sensitivity / 100;
  const minRadius = 0.5 + (1 - strength) * 8;
  const maxRadius = Math.max(bounds.width, bounds.height) * (0.6 + strength * 2.4);
  const ellipses = [];

  for (const { segments } of paths) {
    for (const segment of segments) {
      if (isStraight(segment, epsilon)) continue;
      const span = distance(segment.start, segment.end);
      const tolerance = Math.min(0.5, Math.max(0.04, span * 0.006));
      const circle = fitBezierCircle(segment, tolerance);
      const ellipse = circle
        ? { center: circle.center, radiusX: circle.radius, radiusY: circle.radius, rotation: 0 }
        : fitBezierEllipse(segment, tolerance);
      if (!ellipse) continue;
      const { radiusX, radiusY } = ellipse;
      const minor = Math.min(radiusX, radiusY);
      const major = Math.max(radiusX, radiusY);
      if (minor < minRadius || major > maxRadius || major / minor > 12 || span < major * 0.12) continue;
      if (!ellipses.some(saved => sameEllipse(ellipse, saved))) ellipses.push(ellipse);
    }
  }
  return ellipses.map(ellipse => ({ type: 'path', ...ellipseToCurve(ellipse), style }));
}

function sameEllipse(first, second) {
  const tolerance = Math.max(epsilon, first.radiusX * 0.006, first.radiusY * 0.006);
  if (distance(first.center, second.center) > tolerance) return false;
  const circular = Math.abs(first.radiusX - first.radiusY) <= tolerance;
  return Math.abs(first.radiusX - second.radiusX) <= tolerance &&
    Math.abs(first.radiusY - second.radiusY) <= tolerance &&
    (circular || Math.abs(Math.sin(first.rotation - second.rotation)) <= 0.04);
}

function nearAlignmentCount(anchors, axis) {
  const otherAxis = axis === 'x' ? 'y' : 'x';
  const sorted = anchors.map(anchor => anchor.point).sort((a, b) => a[axis] - b[axis]);
  let count = 0;
  let minOther = Infinity;
  let maxOther = -Infinity;
  let baseline;
  for (const point of sorted) {
    const drift = point[axis] - baseline;
    if (drift >= 0.1 && drift <= 1.5 && Math.max(point[otherAxis] - minOther, maxOther - point[otherAxis]) > 1.5) count++;
    if (baseline === undefined || drift >= 0.1) {
      baseline = point[axis];
      minOther = point[otherAxis];
      maxOther = point[otherAxis];
    } else {
      minOther = Math.min(minOther, point[otherAxis]);
      maxOther = Math.max(maxOther, point[otherAxis]);
    }
  }
  return count;
}

function spacingBounds(sources) {
  const source = sources[0];
  if (sources.length > 1) return sources.map(item => item.bounds).filter(Boolean);
  if (source?.children?.length > 1) return source.children.map(item => item.bounds).filter(Boolean);
  if (source?.children?.length === 1) return spacingBounds(source.children);
  const boxes = (source?.subpaths ?? []).filter(path => path.segments.length).map(pathBounds);
  return boxes.filter(box => !boxes.some(other => other !== box &&
    other.width * other.height > box.width * box.height && other.x <= box.x && other.y <= box.y &&
    other.x + other.width >= box.x + box.width && other.y + other.height >= box.y + box.height));
}

function spacingMarkers(boxes, bounds, outside, dpi) {
  if (!boxes.length) return [];
  const sorted = [...boxes].sort((a, b) => a.x - b.x);
  const stroke = { stroke: palette.blue, fill: null, width: px(0.65, 'pt', dpi) };
  const extensionStroke = { ...stroke, opacity: 0.45, dash: [3, 3] };
  const textStyle = { fill: palette.blue, stroke: null };
  const fontSize = 11;
  const tick = 3;
  const yOutside = bounds.y + bounds.height + fontSize * 1.5;
  const xOutside = bounds.x + bounds.width + fontSize;
  const items = [];
  const label = value => `${Number(value.toFixed(2))} px`;
  let previous = sorted[0];

  for (let index = 1; index < sorted.length; index++) {
    const current = sorted[index];
    const x1 = previous.x + previous.width;
    const x2 = current.x;
    if (x2 - x1 > epsilon) {
      const y = outside ? yOutside : Math.max(previous.y, current.y) + Math.min(previous.height, current.height) / 2;
      const text = label(x2 - x1);
      if (outside) items.push(
        line({ x: x1, y: previous.y + previous.height }, { x: x1, y: y - tick }, extensionStroke),
        line({ x: x2, y: current.y + current.height }, { x: x2, y: y - tick }, extensionStroke),
      );
      items.push(
        line({ x: x1, y }, { x: x2, y }, stroke),
        line({ x: x1, y: y - tick }, { x: x1, y: y + tick }, stroke),
        line({ x: x2, y: y - tick }, { x: x2, y: y + tick }, stroke),
        { type: 'text', at: { x: (x1 + x2) / 2 - text.length * fontSize * 0.25, y: y + tick + 2 }, text,
          size: fontSize, style: textStyle },
      );
    }
    if (current.x + current.width > x1) previous = current;
  }

  const measured = new Set();
  for (const box of sorted) {
    if (box.height <= epsilon) continue;
    const y1 = box.y;
    const y2 = box.y + box.height;
    const key = `${Math.round(y1 / epsilon)},${Math.round(y2 / epsilon)}`;
    if (outside && measured.has(key)) continue;
    const x = outside ? xOutside + measured.size * fontSize * 4 : box.x + box.width - tick;
    measured.add(key);
    if (outside) items.push(
      line({ x: box.x + box.width, y: y1 }, { x: x - tick, y: y1 }, extensionStroke),
      line({ x: box.x + box.width, y: y2 }, { x: x - tick, y: y2 }, extensionStroke),
    );
    items.push(
      line({ x, y: y1 }, { x, y: y2 }, stroke),
      line({ x: x - tick, y: y1 }, { x: x + tick, y: y1 }, stroke),
      line({ x: x - tick, y: y2 }, { x: x + tick, y: y2 }, stroke),
      { type: 'text', at: { x: x + tick + 2, y: (y1 + y2 - fontSize) / 2 }, text: label(box.height),
        size: fontSize, style: textStyle },
    );
  }
  return items;
}

function generate(context, options = {}) {
  const settings = { ...defaults, ...options };
  const sources = context.sources ?? [];
  if (!sources.length) throw new Error('Select your logo vectors before running Construction Grids.');
  const paths = collectPaths(sources);
  if (!paths.length) throw new Error('Select vector curves or shapes for Construction Grids. Convert a copy of unsupported artwork to curves first.');
  const bounds = context.selectionBounds ?? unionBounds(paths.map(pathBounds));
  const frame = expandBounds(bounds, settings.gridSize);
  const anchors = extractAnchors(paths, epsilon);
  const { dpi } = context;
  const anchorStyle = styleFor(settings, 'anchor', dpi);
  const handleStyle = styleFor(settings, 'handle', dpi);
  const outlineStyle = styleFor(settings, 'outline', dpi);
  const duplicateStyle = { ...anchorStyle, stroke: diagnosticColour };
  const anchorItems = settings.anchors ? anchors.map(anchor => mark(anchor.point, settings.anchorSize,
    'rect', anchor.duplicate ? duplicateStyle : anchorStyle)) : [];
  const handles = settings.handles ? extractHandles(paths, epsilon) : [];
  const handleLineStyle = { ...handleStyle, fill: null };
  const duplicateCount = anchors.filter(anchor => anchor.duplicate).length;
  const horizontalDrift = nearAlignmentCount(anchors, 'y');
  const verticalDrift = nearAlignmentCount(anchors, 'x');

  return {
    name: 'KreoROM — Construction Grid',
    hideSources: settings.clean,
    status: `Duplicate anchors: ${duplicateCount} · Near-aligned positions: ${horizontalDrift} horizontal, ${verticalDrift} vertical`,
    groups: [
      { name: 'Circular Trajectories', items: settings.circles
        ? circularTrajectories(paths, bounds, settings.circleSensitivity, styleFor(settings, 'circle', dpi)) : [] },
      { name: 'Anchors', items: anchorItems },
      { name: 'Handles', items: handles.flatMap(handle => [line(handle.anchor, handle.control, handleLineStyle),
        mark(handle.control, settings.handleSize, 'ellipse', handleStyle)]) },
      { name: 'Spacing', items: settings.spacing ? spacingMarkers(spacingBounds(sources), bounds, settings.outside, dpi) : [] },
      { name: 'Gridlines', items: constructionLines(paths, bounds, frame, settings, styleFor(settings, 'grid', dpi)) },
      { name: 'Outlines', items: settings.outlines
        ? paths.map(path => ({ type: 'path', ...path, style: outlineStyle })) : [] },
    ],
  };
}

module.exports = { name, defaults, sections, generate };
