'use strict';

const { expandBounds, rectangleLines, unionBounds } = require('../../core/geometry.js');
const { palette, px } = require('../../core/theme.js');

const name = 'Clearspace';
const defaults = Object.freeze({
  unit: 'mark',
  markSize: 0.5,
  pixels: 32,
  centimetres: 0.5,
  inches: 0.25,
  fillBoxes: false,
  invert: false,
  includeMinimum: false,
  minimumPrint: 20,
  minimumScreen: 64,
});

const sizeControls = {
  mark: { key: 'markSize', label: 'Size (× logomark unit)', type: 'number', min: 0.05, max: 2, step: 0.05 },
  px: { key: 'pixels', label: 'Size (px)', type: 'number', min: 1, max: 10000, step: 1 },
  cm: { key: 'centimetres', label: 'Size (cm)', type: 'number', min: 0.01, max: 100, step: 0.01 },
  in: { key: 'inches', label: 'Size (in)', type: 'number', min: 0.01, max: 48, step: 0.01 },
};

const printControl = {
  key: 'minimumPrint', label: 'Print width (mm)', type: 'number', min: 0.1, max: 1000, step: 0.1,
};
const screenControl = {
  key: 'minimumScreen', label: 'Screen width (px)', type: 'number', min: 1, max: 10000, step: 1,
};

function sections(settings = defaults) {
  const minimum = [{ key: 'includeMinimum', label: 'Include Minimum Size Spec', type: 'checkbox' }];
  if (settings.includeMinimum) minimum.push(printControl, screenControl);
  return [
    {
      title: 'Exclusion distance',
      controls: [
        {
          key: 'unit',
          label: 'Unit',
          type: 'select',
          options: [
            { label: 'Logomark', value: 'mark' },
            { label: 'Pixels', value: 'px' },
            { label: 'Centimeters', value: 'cm' },
            { label: 'Inches', value: 'in' },
          ],
        },
        sizeControls[settings.unit] || sizeControls.mark,
        { key: 'fillBoxes', label: 'Fill the Clearspace Boxes', type: 'checkbox' },
        { key: 'invert', label: 'Invert Components', type: 'checkbox' },
      ],
    },
    { title: 'Minimum size', controls: minimum },
  ];
}

function controlValue(settings, control) {
  const value = settings[control.key];
  return Number.isFinite(value) ? Math.min(control.max, Math.max(control.min, value)) : defaults[control.key];
}

function cornerReference(source, zone, colour) {
  const aspect = Math.min(zone.width / source.bounds.width, zone.height / source.bounds.height);
  const width = source.bounds.width * aspect;
  const height = source.bounds.height * aspect;
  return {
    type: 'reference',
    source,
    bounds: {
      x: zone.x + (zone.width - width) / 2,
      y: zone.y + (zone.height - height) / 2,
      width,
      height,
    },
    style: { opacity: 0.35, fill: colour },
  };
}

function generate(context, settings = defaults) {
  const sources = (context.sources || []).filter(
    (source) => source.bounds && source.bounds.width > 0 && source.bounds.height > 0
  );
  const logo = context.selectionBounds || unionBounds(sources.map((source) => source.bounds));
  if (!sources.length || !logo || logo.width <= 0 || logo.height <= 0) {
    throw new Error('Select your logo artwork before running KreoROM Clearspace Grid.');
  }

  // Selecting a separate logomark lets its full extent define the exclusion unit.
  let reference = sources[0];
  if (sources.length === 2 &&
      sources[1].bounds.width * sources[1].bounds.height < reference.bounds.width * reference.bounds.height) {
    reference = sources[1];
  }
  const unit = sizeControls[settings.unit] ? settings.unit : defaults.unit;
  const size = controlValue(settings, sizeControls[unit]);
  const referenceExtent = sources.length === 2
    ? Math.max(reference.bounds.width, reference.bounds.height)
    : Math.min(logo.width, logo.height);
  const margin = unit === 'mark' ? referenceExtent * size : px(size, unit, context.dpi);
  const outer = expandBounds(logo, margin);
  const right = logo.x + logo.width;
  const bottom = logo.y + logo.height;
  const farRight = outer.x + outer.width;
  const farBottom = outer.y + outer.height;
  const width = px(0.75, 'pt', context.dpi);
  const colour = settings.invert ? '#C4EDFF' : '#0784AA';
  const boxColour = settings.invert ? '#7DD3FC' : palette.cyan;
  const boundaryStyle = { stroke: colour, fill: null, width };
  const innerStyle = { ...boundaryStyle, dash: [5 * width, 3 * width], opacity: 0.8 };
  const tickStyle = { ...boundaryStyle, opacity: 0.55 };
  const guides = rectangleLines(logo).map((line) => ({ ...line, type: 'line', style: innerStyle }));
  for (const x of [logo.x, right]) {
    guides.push(
      { type: 'line', start: { x, y: outer.y }, end: { x, y: logo.y }, style: tickStyle },
      { type: 'line', start: { x, y: bottom }, end: { x, y: farBottom }, style: tickStyle }
    );
  }
  for (const y of [logo.y, bottom]) {
    guides.push(
      { type: 'line', start: { x: outer.x, y }, end: { x: logo.x, y }, style: tickStyle },
      { type: 'line', start: { x: right, y }, end: { x: farRight, y }, style: tickStyle }
    );
  }

  const corners = [
    { x: outer.x, y: outer.y, width: margin, height: margin },
    { x: right, y: outer.y, width: margin, height: margin },
    { x: outer.x, y: bottom, width: margin, height: margin },
    { x: right, y: bottom, width: margin, height: margin },
  ];
  const sides = [
    { x: logo.x, y: outer.y, width: logo.width, height: margin },
    { x: logo.x, y: bottom, width: logo.width, height: margin },
    { x: outer.x, y: logo.y, width: margin, height: logo.height },
    { x: right, y: logo.y, width: margin, height: logo.height },
  ];
  const markers = settings.fillBoxes
    ? [...corners, ...sides].map((bounds) => ({
        type: 'rect', bounds, style: { fill: boxColour, stroke: null, opacity: 0.18 },
      }))
    : corners.map((bounds) => unit === 'mark'
      ? cornerReference(reference, bounds, boxColour)
      : { type: 'rect', bounds, style: { ...boundaryStyle, opacity: 0.35 } });

  const groups = [
    {
      name: 'Exclusion Boundary',
      items: rectangleLines(outer).map((line) => ({ ...line, type: 'line', style: boundaryStyle })),
    },
    { name: 'Clearspace Guides', items: guides },
    { name: settings.fillBoxes ? 'Clearspace Boxes' : 'Corner Units', items: markers },
  ];
  if (settings.includeMinimum) {
    const print = controlValue(settings, printControl);
    const screen = Math.round(controlValue(settings, screenControl));
    const textSize = px(10, 'pt', context.dpi);
    groups.unshift({
      name: 'Minimum Size',
      items: [{
        type: 'text',
        at: { x: outer.x, y: farBottom + textSize * 0.75 },
        text: `Minimum width · Print ${print} mm · Screen ${screen} px`,
        size: textSize,
        style: { fill: settings.invert ? palette.white : palette.ink, stroke: null },
      }],
    });
  }
  return { name: 'KreoROM — Clearspace Grid', groups };
}

module.exports = { name, defaults, sections, generate };
