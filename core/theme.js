'use strict';

const palette = Object.freeze({
  guide: '#00B4FF',
  magenta: '#D946EF',
  cyan: '#38BDF8',
  ink: '#111111',
  white: '#FFFFFF',
  grey: '#8E8E93',
  blue: '#2563EB',
});

const unitsPerInch = Object.freeze({ pt: 72, in: 1, cm: 2.54, mm: 25.4 });

function px(value, unit, dpi) {
  if (unit === 'px') return value;
  if (!Object.hasOwn(unitsPerInch, unit)) throw new RangeError('Unknown unit: ' + unit);
  return value * dpi / unitsPerInch[unit];
}

module.exports = {
  palette,
  px,
  studioName: 'KreoROM Studio',
  previewName: '__KreoROM_Preview__',
};
