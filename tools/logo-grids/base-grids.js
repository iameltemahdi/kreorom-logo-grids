'use strict';

const { goldenRatioGrid, hexagonGrid, isometricGrid, squareGrid } = require('../../core/geometry.js');
const { palette, px } = require('../../core/theme.js');

const name = 'Base Grids';
const modes = ['Square', 'Isometric', 'Hexagon', 'Golden Ratio'];
const defaults = Object.freeze({
  mode: 'Square',
  size: 50,
  sizeUnit: 'px',
  strokeWeight: 1,
  hexOrientation: 'flat',
  goldenDepth: 8,
  goldenSpiral: false,
});

function sections(settings = defaults) {
  const controls = [{
    key: 'mode', label: 'Grid type', type: 'select',
    options: modes.map(label => ({ label, value: label })),
  }];

  if (settings.mode === 'Golden Ratio') {
    controls.push(
      { key: 'goldenDepth', label: 'Subdivisions', type: 'number', min: 4, max: 15, step: 1 },
      { key: 'goldenSpiral', label: 'Include spiral', type: 'checkbox' },
    );
  } else {
    controls.push(
      { key: 'size', label: settings.mode === 'Hexagon' ? 'Hexagon radius' : 'Module size',
        type: 'number', min: 4, max: 512, step: 1 },
      { key: 'sizeUnit', label: 'Size unit', type: 'select', options: [
        { label: 'Pixels (px)', value: 'px' }, { label: 'Points (pt)', value: 'pt' },
      ] },
    );
  }

  if (settings.mode === 'Hexagon') {
    controls.push({
      key: 'hexOrientation', label: 'Orientation', type: 'select', options: [
        { label: 'Flat top', value: 'flat' }, { label: 'Pointy top', value: 'pointy' },
      ],
    });
  }

  controls.push({ key: 'strokeWeight', label: 'Stroke weight (pt)', type: 'number', min: 0.1, max: 6, step: 0.05 });
  return [{ title: 'Grid', controls }];
}

function generate(context, options = {}) {
  const settings = { ...defaults, ...options };
  const { mode } = settings;
  const bounds = context.selectionBounds ?? context.pageBounds;
  if (!bounds || (bounds.width <= 0 && bounds.height <= 0)) {
    throw new Error('Open a page or select artwork with measurable bounds.');
  }
  // A vertical or horizontal selection can have one zero-size dimension.
  const frame = { ...bounds, width: Math.max(1, bounds.width), height: Math.max(1, bounds.height) };
  const size = px(settings.size, settings.sizeUnit, context.dpi);
  const style = { stroke: palette.blue, fill: null, width: px(settings.strokeWeight, 'pt', context.dpi) };

  let grid;
  switch (mode) {
    case 'Isometric':
      grid = isometricGrid(frame, size);
      break;
    case 'Hexagon':
      grid = hexagonGrid(frame, size, settings.hexOrientation);
      break;
    case 'Golden Ratio':
      grid = goldenRatioGrid(frame, Math.round(settings.goldenDepth), settings.goldenSpiral);
      break;
    default:
      grid = squareGrid(frame, size);
  }

  return {
    name: `KreoROM — Base Grid (${mode})`,
    guideName: `KreoROM — ${mode} Grid (Guides)`,
    groups: [{ name: 'Grid Lines', items: [
      ...grid.lines.map(line => ({ type: 'line', ...line, style })),
      ...grid.curves.map(curve => ({ type: 'path', ...curve, style })),
    ] }],
  };
}

module.exports = { name, defaults, sections, generate };
