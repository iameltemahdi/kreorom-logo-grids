'use strict';

const { Dialog, DialogResult } = require('/dialog.js');
const { UnitType } = require('/units.js');
const { Document, createContext, rgba, hexColour } = require('../../core/affinity-adapter.js');
const { PreviewManager } = require('../../core/preview-manager.js');
const { studioName } = require('../../core/theme.js');
const tools = {
  base: require('./base-grids.js'),
  construction: require('./construction.js'),
  lockup: require('./lockup-grids.js'),
  clearspace: require('./clearspace-grids.js'),
};

function isOk(result) {
  return (result?.value ?? result) === (DialogResult.Ok?.value ?? DialogResult.Ok);
}

function chooseTool() {
  const dialog = Dialog.create(studioName + ' — Logo Grids');
  const keys = Object.keys(tools);
  const mode = dialog.addColumn().addGroup('Tool')
    .addRadioGroup('Logo Grids', Object.values(tools).map(tool => tool.name), 0);
  return isOk(dialog.runModal()) ? keys[mode.selectedIndex] : null;
}

function controlId({ key, label }) {
  return key + '|' + label;
}

function discoverSections(tool) {
  const sections = new Map();
  const visited = new Set();
  function visit(settings) {
    const layout = tool.sections(settings);
    const signature = JSON.stringify(layout);
    if (visited.has(signature)) return;
    visited.add(signature);
    for (const { title, controls } of layout) {
      if (!sections.has(title)) sections.set(title, new Map());
      for (const control of controls) sections.get(title).set(controlId(control), control);
    }
    for (const { controls } of layout) {
      for (const control of controls) {
        const choices = control.type === 'select' ? control.options.map(option => option.value) :
          control.type === 'checkbox' ? [!settings[control.key]] : [];
        for (const value of choices) {
          if (value !== settings[control.key]) visit({ ...settings, [control.key]: value });
        }
      }
    }
  }
  visit(tool.defaults);
  return sections;
}

function createControl(group, descriptor, value) {
  const { label, type } = descriptor;
  if (type === 'checkbox') {
    const item = group.addCheckBox(label, value);
    return { item, read: () => item.value };
  }
  if (type === 'select') {
    const { options } = descriptor;
    const item = group.addComboBox(label, options.map(option => option.label),
      options.findIndex(option => option.value === value));
    return { item, read: () => options[item.selectedIndex].value };
  }
  if (type === 'colour') {
    const item = group.addColourPicker(label, rgba(value));
    return { item, read: () => hexColour(item.value) };
  }
  const { min, max, step } = descriptor;
  const precision = String(step).split('.')[1]?.length ?? 0;
  const item = group.addUnitValueEditor(label, UnitType.Number, UnitType.Number, value, min, max)
    .setPrecision(precision).setShowPopupSlider(true);
  return { item, read: () => precision === 0 ? Math.round(item.value) : item.value };
}

function showTool(id, doc) {
  const tool = tools[id];
  const context = createContext(doc, id !== 'base');
  // Surface missing-selection errors before opening the modal.
  tool.generate(context, tool.defaults);

  const preview = new PreviewManager(context, tool.generate);
  const dialog = Dialog.create('KreoROM — ' + tool.name);
  dialog.initialWidth = 460;
  const column = dialog.addColumn();
  const sections = discoverSections(tool);
  const titles = Array.from(sections.keys());
  const tab = id === 'construction'
    ? column.addGroup('Construction').addButtonSet('Section', titles, 0) : null;
  const settings = { ...tool.defaults };
  const groups = new Map();
  const rows = [];
  for (const [title, descriptors] of sections) {
    const group = column.addGroup(tab ? '' : title);
    groups.set(title, group);
    const headings = new Set();
    for (const [key, descriptor] of descriptors) {
      if (descriptor.group && !headings.has(descriptor.group)) {
        group.addStaticText('', descriptor.group);
        headings.add(descriptor.group);
      }
      rows.push({ key, title, descriptor, ...createControl(group, descriptor, settings[descriptor.key]) });
    }
  }
  const actions = column.addGroup('Actions');
  const status = actions.addStaticText('', '').setIsFullWidth();
  const clear = actions.addButton('Clear All');
  const guides = id !== 'construction' ? actions.addButton('Make Guides') : null;

  function syncControls() {
    const shown = new Map(tool.sections(settings).map(({ title, controls }) =>
      [title, new Set(controls.map(controlId))]));
    for (const [title, group] of groups) group.isVisible = !tab || title === titles[tab.selectedIndex];
    for (const row of rows) {
      const visible = Boolean(shown.get(row.title)?.has(row.key));
      if (row.item.isVisible !== visible) row.item.isVisible = visible;
    }
  }

  function setStatus(message) {
    status.text = message || (preview.scene ? 'Preview active. OK finalizes.' : 'No grid elements selected.');
    clear.isEnabled = Boolean(preview.scene);
    if (guides) guides.isEnabled = Boolean(preview.scene);
  }

  function update() {
    try {
      syncControls();
      setStatus(preview.update(settings));
    } catch (error) {
      setStatus(error.message);
      console.error(error.stack ?? error);
    }
  }

  for (const row of rows) {
    row.item.onValueChangedHandler = () => {
      const next = row.read();
      if (Object.is(settings[row.descriptor.key], next)) return;
      settings[row.descriptor.key] = next;
      // Duplicate labels for mode-specific fields share their value.
      for (const peer of rows) {
        if (peer !== row && peer.descriptor.key === row.descriptor.key &&
          peer.descriptor.type === 'number' && peer.item.value !== next) peer.item.value = next;
      }
      update();
    };
  }
  if (tab) tab.onValueChangedHandler = syncControls;
  clear.onClickHandler = () => {
    preview.clear();
    setStatus('Preview cleared. Change a setting to preview again.');
  };
  if (guides) guides.onClickHandler = () => {
    try {
      if (preview.commit(true)) setStatus('Guides created.');
    } catch (error) {
      setStatus(error.message);
      console.error(error.stack ?? error);
    }
  };

  try {
    update();
    if (isOk(dialog.runModal())) preview.commit(false);
  } finally {
    preview.clear();
  }
}

function run(toolId) {
  const doc = Document.current;
  if (!doc) {
    alert('Open an Affinity document before running KreoROM Logo Grids.');
    return;
  }
  try {
    const id = toolId ?? chooseTool();
    if (id) showTool(id, doc);
  } catch (error) {
    alert(error.message);
    console.error(error.stack ?? error);
  }
}

module.exports = { run };
