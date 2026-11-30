'use strict';

const { dedupeLines } = require('../../core/geometry.js');
const { palette, px } = require('../../core/theme.js');

const name = 'Lockup';
const defaults = Object.freeze({
  type: 'horizontal',
  horizontal: 6,
  vertical: 3,
});

function sections() {
  return [
    {
      title: 'Proportions',
      controls: [
        {
          key: 'type',
          label: 'Lockup type',
          type: 'select',
          options: [
            { label: 'Horizontal', value: 'horizontal' },
            { label: 'Vertical', value: 'vertical' },
            { label: 'Condensed', value: 'condensed' },
            { label: 'Partner', value: 'partner' },
          ],
        },
        { key: 'horizontal', label: 'Horizontal divider quantity', type: 'number', min: 1, max: 12, step: 1 },
        { key: 'vertical', label: 'Vertical divider quantity', type: 'number', min: 1, max: 12, step: 1 },
      ],
    },
  ];
}

function dividerCount(value, fallback) {
  return Number.isFinite(value) ? Math.max(1, Math.min(12, Math.round(value))) : fallback;
}

function centreReference(source, zone) {
  const { width, height } = source.bounds;
  const scale = Math.min(zone.width / width, zone.height / height);
  return {
    type: 'reference',
    source,
    bounds: {
      x: zone.x + (zone.width - width * scale) / 2,
      y: zone.y + (zone.height - height * scale) / 2,
      width: width * scale,
      height: height * scale,
    },
    style: { opacity: 0.15, fill: palette.grey },
  };
}

function generate(context, settings = defaults) {
  const sources = (context.sources || []).filter(
    (source) => source.bounds && source.bounds.width > 0 && source.bounds.height > 0
  );
  const mark = sources[0];
  if (!mark) {
    throw new Error('Select the logomark or primary logo before running KreoROM Lockup Grid.');
  }

  const { x, y, width, height } = mark.bounds;
  const horizontal = dividerCount(settings.horizontal, defaults.horizontal);
  const vertical = dividerCount(settings.vertical, defaults.vertical);
  const column = width / vertical;
  const row = height / horizontal;
  const right = x + width;
  const bottom = y + height;
  const lines = [];
  const references = [];
  const addHorizontal = (at, left, end) =>
    lines.push({ start: { x: left, y: at }, end: { x: end, y: at } });
  const addVertical = (at, top, end) =>
    lines.push({ start: { x: at, y: top }, end: { x: at, y: end } });

  let leftEdge = x - width / 4;
  let rightEdge = right + width / 4;
  let topEdge = y - height / 2;
  let bottomEdge = bottom + height / 2;

  switch (settings.type) {
    case 'vertical':
      bottomEdge = bottom + row + height;
      addHorizontal(bottom + row, leftEdge, rightEdge);
      addHorizontal(bottomEdge, leftEdge, rightEdge);
      references.push(centreReference(mark, mark.bounds));
      break;
    case 'condensed':
      leftEdge = x - width;
      rightEdge = right + width;
      topEdge = y;
      bottomEdge = bottom + row + height * 0.75;
      addHorizontal(bottom + row, leftEdge, rightEdge);
      addHorizontal(bottom + row + height * 0.375, leftEdge, rightEdge);
      addHorizontal(bottomEdge, leftEdge, rightEdge);
      addVertical(leftEdge, topEdge, bottomEdge);
      addVertical(rightEdge, topEdge, bottomEdge);
      references.push(
        centreReference(mark, { x: leftEdge, y, width, height }),
        centreReference(mark, { x: right, y, width, height })
      );
      break;
    case 'partner': {
      const gapStart = right + column / 2;
      const divider = gapStart + column / 2;
      const partnerStart = divider + column;
      const partnerEnd = partnerStart + width;
      rightEdge = partnerEnd + width / 4;
      addVertical(gapStart, topEdge, bottomEdge);
      addVertical(divider, topEdge, bottomEdge);
      addVertical(partnerStart, topEdge, bottomEdge);
      addVertical(partnerEnd, y, bottom);
      references.push(
        centreReference(mark, mark.bounds),
        centreReference(sources[1] || mark, { x: partnerStart, y, width, height })
      );
      break;
    }
    default:
      rightEdge = x + width * 4 + column;
      addVertical(right + column, topEdge, bottomEdge);
      addVertical(rightEdge, y, bottom);
      references.push(centreReference(mark, mark.bounds));
  }

  for (let index = 0; index <= horizontal; index++) {
    addHorizontal(y + index * row, leftEdge, rightEdge);
  }
  for (let index = 0; index <= vertical; index++) {
    addVertical(x + index * column, topEdge, bottomEdge);
  }

  const style = { stroke: palette.magenta, fill: null, width: px(0.65, 'pt', context.dpi) };
  return {
    name: 'KreoROM — Lockup Grid',
    groups: [
      { name: 'Grid Lines', items: dedupeLines(lines, 0.01).map((line) => ({ type: 'line', ...line, style })) },
      { name: 'Logo Reference', items: references },
    ],
  };
}

module.exports = { name, defaults, sections, generate };
