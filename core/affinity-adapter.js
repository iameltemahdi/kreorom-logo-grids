'use strict';

const { Document } = require('/document.js');
const {
  AddChildNodesCommandBuilder, CompoundCommandBuilder, DocumentCommand, InsertionMode,
} = require('/commands.js');
const { VisibilityMode } = require('affinity:dom');
const { BlendMode } = require('affinity:common');
const { Colour } = require('/colours.js');
const { FillDescriptor } = require('/fills.js');
const { Curve, CurveBuilder, Point, PolyCurve, Rectangle, Transform } = require('/geometry.js');
const { LineStyle, LineStyleDescriptor, LineType } = require('/linestyle.js');
const { ArtTextNodeDefinition, ContainerNodeDefinition, PolyCurveNodeDefinition } = require('/nodes.js');
const { Selection } = require('/selections.js');
const { StoryBuilder } = require('/storybuilder.js');
const { unionBounds } = require('./geometry.js');
const { palette, previewName, px } = require('./theme.js');

function compound(commands) {
  const builder = CompoundCommandBuilder.create();
  for (const command of commands) builder.addCommand(command);
  return builder.createCommand();
}

function add(definitions, select, mode, target) {
  const builder = AddChildNodesCommandBuilder.create();
  builder.autoName = false;
  builder.forcePixelAlignment = false;
  if (target) builder.setInsertionTarget(target);
  if (mode !== undefined) builder.setInsertionMode(mode);
  for (const definition of definitions) builder.addNode(definition);
  return builder.createCommand(select);
}

function box(rectangle) {
  const { x, y, width, height } = rectangle;
  return { x, y, width, height };
}

function point({ x, y }) {
  return { x, y };
}

function readSubpaths(poly, transform) {
  if (!poly) return [];
  return Array.from(poly, curve => ({
    closed: curve.isClosed,
    segments: curve.beziers.toArray().map(bezier => {
      const { start, c1, c2, end } = transform ? bezier.transformed(transform) : bezier;
      return { start: point(start), c1: point(c1), c2: point(c2), end: point(end) };
    }),
  })).filter(path => path.segments.length > 0);
}

function readTextOutlines(doc, node) {
  // Convert a selected duplicate in an Affinity preview, then discard the entire command.
  const selection = Selection.create(doc, node);
  const copy = DocumentCommand.createTransform(selection, new Transform(), { duplicateNodes: true });
  const convert = DocumentCommand.createConvertToCurves(null);
  try {
    doc.executeCommand(compound([DocumentCommand.createSetSelection(selection), copy, convert]), true);
    return doc.selection.nodes.toArray()
      .filter(candidate => !selection.containsItem(candidate) && !candidate.isTextNode)
      .map(candidate => readSource(doc, candidate, false));
  } finally {
    clearPreviews(doc);
  }
}

function readSource(doc, node, convertText) {
  const bounds = box(node.getSpreadBaseBox());
  let children = node.children.toArray().filter(child => child.isVisible)
    .map(child => readSource(doc, child, convertText));
  let subpaths = [];
  if (node.isPolyCurveNode) {
    subpaths = readSubpaths(node.polyCurve, node.baseToSpreadTransform);
  } else if (node.isShapeNode) {
    subpaths = readSubpaths(node.shape.getCurves(node.shapeBoundingBox, node.baseToSpreadTransform));
  } else if (node.isTextNode && convertText) {
    children = readTextOutlines(doc, node);
  }
  return { bounds, subpaths, children, hasFill: subpaths.length > 0 && node.hasBrushFill };
}

function artboardForNode(node) {
  for (let ancestor = node; ancestor; ancestor = ancestor.parent) {
    if (ancestor.isArtboardEnabled) return ancestor;
  }
  return null;
}

function createContext(doc, includeVectors = true) {
  const spread = doc.currentSpread;
  const selection = doc.selection;
  const nodes = selection.nodes.toArray();
  const artwork = Selection.create(doc, nodes.filter(node => !node.isArtboardEnabled), true).nodes.toArray();
  const artboard = nodes.map(artboardForNode).find(Boolean) ?? spread.artboards[0]?.node;
  const pageBounds = box(artboard ? artboard.artboardSpreadBaseBox : spread.getSpreadExtents());
  const sources = artwork.map(node => includeVectors ? readSource(doc, node, true) : {
    bounds: box(node.getSpreadBaseBox()), subpaths: [], children: [],
  });
  return {
    doc, artwork, selection, artboard, spread, pageBounds, sources, dpi: doc.dpi,
    selectionBounds: sources.length ? unionBounds(sources.map(source => source.bounds)) : null,
  };
}

function rgba(hex, opacity = 1) {
  const value = Number.parseInt(hex.slice(1), 16);
  return Colour.createRGBA8({
    r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255,
    alpha: Math.round(255 * opacity),
  });
}

function hexColour(colour) {
  const { r, g, b } = colour.getRGBA8(true);
  return '#' + [r, g, b].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function fill(hex, opacity) {
  return hex ? FillDescriptor.createSolid(rgba(hex, opacity), BlendMode.Normal) : FillDescriptor.createNone();
}

function asRectangle({ x, y, width, height }) {
  return new Rectangle(x, y, width, height);
}

function pathCurve({ segments, closed }, map = point) {
  const builder = CurveBuilder.create().begin(map(segments[0].start));
  for (const segment of segments) {
    const { start, end, c1 = start, c2 = end } = segment;
    if (c1.x === start.x && c1.y === start.y && c2.x === end.x && c2.y === end.y) {
      // Closing a straight last edge explicitly would duplicate the initial anchor.
      if (closed && segment === segments[segments.length - 1] &&
        end.x === segments[0].start.x && end.y === segments[0].start.y) continue;
      builder.lineTo(map(end));
    } else {
      builder.addBezier(map(c1), map(c2), map(end));
    }
  }
  if (closed) builder.close();
  return builder.createCurve();
}

function makeCurve(item) {
  switch (item.type) {
    case 'line': return Curve.createLineXY(item.start.x, item.start.y, item.end.x, item.end.y);
    case 'rect': return Curve.createRectangle(asRectangle(item.bounds));
    case 'ellipse': return Curve.createEllipse(asRectangle(item.bounds));
    case 'path': return pathCurve(item);
    default: throw new Error('Unsupported scene geometry: ' + item.type);
  }
}

function curveDefinition(curves, style, name) {
  const { width = 1, dash, opacity = 1 } = style;
  const poly = PolyCurve.create();
  for (const curve of curves) poly.addCurve(curve);
  const lineStyle = dash ? LineStyleDescriptor.create(LineStyle.create({
    type: LineType.Dash, weight: width, dashPattern: dash.map(length => length / width),
  })) : LineStyleDescriptor.createDefault(width);
  return PolyCurveNodeDefinition.create(
    poly, fill(style.fill, opacity), fill(style.stroke, opacity), lineStyle, FillDescriptor.createNone(),
  ).setUserDescription(name);
}

function textDefinition(item, doc) {
  const story = StoryBuilder.create().setToArtisticTextDefaultStyle(doc.dpi, doc.rasterFormat);
  const glyph = story.glyphAtts;
  glyph.height = item.size;
  glyph.brushFill = fill(item.style.fill ?? palette.ink, item.style.opacity);
  story.setGlyphAtts(glyph).addText(item.text);
  return ArtTextNodeDefinition.createFromStoryBuilder(new Point(item.at.x, item.at.y), story)
    .setUserDescription(item.text);
}

function referenceDefinitions(item, context) {
  const { source, bounds, style } = item;
  const original = source.bounds;
  const sx = original.width > 0 ? bounds.width / original.width : 1;
  const sy = original.height > 0 ? bounds.height / original.height : 1;
  const map = ({ x, y }) => ({
    x: item.flipX ? bounds.x + bounds.width - (x - original.x) * sx : bounds.x + (x - original.x) * sx,
    y: item.flipY ? bounds.y + bounds.height - (y - original.y) * sy : bounds.y + (y - original.y) * sy,
  });
  function walk(entry) {
    const definitions = entry.children.flatMap(walk);
    if (entry.subpaths.length) {
      const tint = style.fill ?? palette.ink;
      const appearance = entry.hasFill
        ? { ...style, fill: tint }
        : { ...style, fill: null, stroke: tint, width: px(0.75, 'pt', context.dpi) };
      definitions.push(curveDefinition(entry.subpaths.map(path => pathCurve(path, map)), appearance, 'Reference mark'));
    }
    return definitions;
  }
  const definitions = walk(source);
  return definitions.length ? definitions : [
    curveDefinition([Curve.createRectangle(asRectangle(bounds))], {
      stroke: style.fill ?? palette.grey, width: px(0.75, 'pt', context.dpi), opacity: style.opacity, dash: [4, 4],
    }, 'Reference bounds'),
  ];
}

function groupDefinitions(group, context) {
  const definitions = [];
  const batches = new Map();
  for (const item of group.items) {
    if (item.type === 'text') {
      definitions.push(textDefinition(item, context.doc));
    } else if (item.type === 'reference') {
      definitions.push(...referenceDefinitions(item, context));
    } else if (item.type === 'line' || !item.style.fill) {
      // Combine only unfilled/line items so overlapping filled paths retain their own winding.
      const key = JSON.stringify(item.style);
      if (!batches.has(key)) batches.set(key, { style: item.style, curves: [] });
      batches.get(key).curves.push(makeCurve(item));
    } else {
      definitions.push(curveDefinition([makeCurve(item)], item.style, group.name));
    }
  }
  // Draw strokes before individual filled shapes so marker faces cover their stems.
  return [...Array.from(batches.values(), batch => curveDefinition(batch.curves, batch.style, group.name)),
    ...definitions];
}

function gridCommand(context, scene, preview) {
  const groups = scene.groups.map(group => ({
    name: group.name, definitions: groupDefinitions(group, context),
  })).filter(group => group.definitions.length);
  if (!groups.length) return null;

  const commands = [add([ContainerNodeDefinition.create(preview ? previewName : scene.name)],
    true, InsertionMode.Inside_AtFront, context.artboard ?? context.spread)];
  // A group created from the current batch becomes the insertion sibling for the next batch.
  // Native layers are listed front-to-back, so insert the lowest logical group first.
  for (const [index, group] of groups.reverse().entries()) {
    commands.push(add(group.definitions, true, index === 0 ? InsertionMode.Inside_AtFront : InsertionMode.Default));
    commands.push(DocumentCommand.createGroupNodes(null));
    commands.push(DocumentCommand.createSetDescription(null, group.name));
  }
  if (preview && scene.hideSources) {
    commands.push(DocumentCommand.createSetVisibility(Selection.create(context.doc, context.artwork), false));
  }
  commands.push(DocumentCommand.createSetSelection(context.selection));
  return compound(commands);
}

function guidesCommand(context, scene) {
  const items = scene.groups.flatMap(group => group.items).filter(item => item.type === 'line' || item.type === 'path');
  if (!items.length) return null;
  const epsilon = 0.0001;
  const positions = { x: new Map(), y: new Map() };
  let hasCustomGeometry = false;
  for (const line of items) {
    if (line.type !== 'line') {
      hasCustomGeometry = true;
      continue;
    }
    const axis = Math.abs(line.start.y - line.end.y) < epsilon ? 'y' :
      Math.abs(line.start.x - line.end.x) < epsilon ? 'x' : null;
    if (!axis) {
      hasCustomGeometry = true;
      continue;
    }
    const position = line.start[axis];
    positions[axis].set(Math.round(position / epsilon), position);
  }
  const commands = [];
  if (hasCustomGeometry) {
    const guideStyle = { stroke: palette.guide, width: px(0.6, 'pt', context.dpi) };
    const name = scene.guideName ?? scene.name + ' (Guides)';
    const definition = curveDefinition(items.map(makeCurve), guideStyle, 'Guide paths');
    commands.push(add([ContainerNodeDefinition.create(name)], true, InsertionMode.Inside_AtFront,
      context.artboard ?? context.spread));
    commands.push(add([definition], false, InsertionMode.Inside_AtFront));
    commands.push(DocumentCommand.createSetVisibility(null, false, { visibilityMode: VisibilityMode.Export }));
    commands.push(DocumentCommand.createSetEditable(null, false));
  } else {
    if (context.artboard) {
      commands.push(DocumentCommand.createSetSelection(Selection.create(context.doc, context.artboard)));
    }
    for (const [axis, offsets] of Object.entries(positions)) {
      for (const offset of offsets.values()) commands.push(DocumentCommand.createAddGuide(axis === 'y', offset));
    }
  }
  commands.push(DocumentCommand.createSetSelection(context.selection));
  return compound(commands);
}

function clearPreviews(doc) {
  // The dedicated SDK command must run directly to avoid a compound history entry.
  doc.clearPreviews();
}

module.exports = { Document, createContext, gridCommand, guidesCommand, clearPreviews, rgba, hexColour };
