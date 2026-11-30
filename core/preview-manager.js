'use strict';

const { clearPreviews, gridCommand, guidesCommand } = require('./affinity-adapter.js');

class PreviewManager {
  constructor(context, generate) {
    this.context = context;
    this.generate = generate;
    this.scene = null;
    this.active = false;
  }

  clear() {
    if (this.active) clearPreviews(this.context.doc);
    this.active = false;
    this.scene = null;
  }

  update(settings) {
    try {
      const scene = this.generate(this.context, settings);
      const command = gridCommand(this.context, scene, true);
      if (!command) {
        this.clear();
        return scene.status;
      }
      this.active = true;
      this.context.doc.executeCommand(command, true);
      this.scene = scene;
      return scene.status;
    } catch (error) {
      this.clear();
      throw error;
    }
  }

  commit(asGuides) {
    const scene = this.scene;
    if (!scene) return false;
    this.clear();
    const command = asGuides ? guidesCommand(this.context, scene) : gridCommand(this.context, scene, false);
    if (!command) return false;
    this.context.doc.executeCommand(command);
    return true;
  }
}

module.exports = { PreviewManager };
