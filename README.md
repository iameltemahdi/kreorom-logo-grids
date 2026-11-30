# KreoROM Studio · Logo Grids

Build editable base, construction, lockup, and clearspace grids in Affinity by Canva. Each tool opens an Affinity dialog with a canvas preview and groups its output in the Layers panel.

Logo Grids is a beta release for Affinity 3.3 or later. It uses Affinity’s scripting API, which is also in beta. [Affinity SDK documentation](https://sdk.affinity.studio/)

## Install in Affinity

1. Use Affinity 3.3 or later. In **Settings → Scripting**, turn on **Enable Affinity Scripting**. [Affinity scripting settings](https://www.affinity.studio/help/desktop-settings-scripting/)
2. Open **Scripts Library** and **Script Editor** from **Window → Scripting**, or enable **Scripting Studio** through the Studio Manager. In the Scripts Library panel, open **Panel Preferences → New Category** and name the category **KreoROM Studio**. [Affinity guide to running scripts](https://www.affinity.studio/help/running-scripts/)
3. Open `dist/KreoROM Logo Grids.js` in a plain-text editor and copy the entire file. In Affinity’s Script Editor choose **New Script**, replace the editor contents with the copied code, and keep the script in its default CommonJS mode.
4. In the Script Editor choose **Save As**, name it **KreoROM Logo Grids**, select **KreoROM Studio**, and save. Repeat with any of the other four files in `dist/` for direct access to individual tools.
5. Open a document and run a saved script from the Scripts Library. The launcher offers all four tools. The bundles use the in-app Affinity SDK and work with file system, network, and dynamic code generation permissions disabled.

## Try the four tools

| Tool | Check in Affinity |
| --- | --- |
| Base Grids | Open a page or select artwork to fit its bounds. In a multi-artboard document, select the desired artboard in Layers to use its full bounds. Switch between Square, Isometric, Hexagon, and Golden Ratio. Change module size or subdivision depth and stroke weight. Try **Make Guides** and finalize the vector grid in a separate run. |
| Construction Grid | Select a logo containing straight and curved segments. Turn on Circles, Anchors, Handles, and Spacing. Adjust their styling and detection preferences. Try **Clean** and check the audit for duplicate anchors and near-alignment drift. |
| Lockup Grid | Select the logomark, or select the primary lockup for Partner. Compare Horizontal, Vertical, Condensed, and Partner while changing both divider quantities. Condensed shows flanking reference marks. Partner uses another selected object for its reference when available. |
| Clearspace Grid | Select a logo. With two selected components, the smaller one supplies the Logomark unit and the selection bounds define the target. With one object, the shorter side defines the unit. Test Pixels, Centimeters, or Inches, then enable filled boxes and the optional print and screen minimum widths. |

After previewing, use **Cancel** or **Clear All** to check that the preview disappears. Use **OK** to finalize a grid, then **Undo** once to check that the generated output is removed.

**Make Guides** commits immediately. Horizontal and vertical layouts create native guides in the document’s guide colour. Layouts containing angled lines or curves create a locked cyan layer with export visibility disabled. **Clean** in Construction temporarily hides the source artwork in the preview so the generated outlines are easier to inspect. Affinity restores the originals’ visibility when you finalize or dismiss the dialog.

## Build and test

From this project directory, use Node.js 18 or later.

```sh
node --test
node scripts/build.js
```

The build writes five copy-and-paste bundles to `dist/`. The geometry and Bézier tests run outside Affinity. `core/` contains the shared geometry, theme, preview handling, and host adapter. `tools/logo-grids/` holds the four independent grid generators and the launcher.

## License

Copyright © 2026 KreoROM Studio. Released under the [MIT License](LICENSE).
