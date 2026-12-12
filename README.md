# Gradient Generator

A browser studio for moving gradients, still colour studies and retro patterns. Built with React, TypeScript, Tailwind CSS and Vite.

## Create

1. In **Presets**, search by name or filter the gallery by style. Select a thumbnail to apply it. Use the heart to keep a favourite.
2. Switch the same panel to **Adjust** to change the gradient type, colour, light, position, grain and motion. Drag the handles or focus them and use the arrow keys. Switching back to **Presets** keeps your filters and edits. On a phone, the panel sits below the artwork. Tap the artwork to expand it.
3. Paste HEX colours such as `#36c #17365e #ea905d`. Lock swatches to protect them. **Variations** shows six palettes on the same frame and applies your choice as one undoable edit. **Shuffle** changes colours while keeping the composition. **Remix** also changes the composition.
4. Choose an export ratio below the artwork to preview the crop. **Frame** switches between this ratio and filling the available space. **Clean preview** hides the controls. Press Escape to return. Still, Retro and Patterns are static. Moving styles start paused if the browser requests reduced motion.
5. Select the **T** button to try a headline. Adjust alignment, height, text colour and overlay strength. The contrast estimate uses the area occupied by each line on one still frame or seven samples over twelve seconds of motion. The weakest sample appears in the inspector. Text and tint are preview aids and stay out of exports.

## Save and reopen

The editor saves changed drafts in the current browser. Closing an idle tab leaves newer work intact. If two tabs edit the draft, look for a recovered version in **My gradients**.

Open **My gradients** beside **Export** in the top bar to save a named snapshot. Save again under the same name to add a version. You can duplicate a version, open it or compare any two versions at a shared aspect ratio. Changing the comparison ratio leaves both originals intact.

Drop an exported JSON file onto the editor or use **Import JSON**. Check the preview and name, then select **Save and open**. Earlier layered documents open with their layer controls. The original v1 draft storage key stays untouched.

Projects, drafts and favourites live in local storage for this site and browser profile. Export JSON to keep a backup, move to a different device or work around disabled or full storage.

## Export

Opening **Export** freezes the frame while you switch formats. The dialog shows the output size and a short preview of large files. Copy and download include the complete code.

1. **PNG** captures a frame at widths from 1280 to 3840 pixels.
2. **CSS** and **Tailwind v4** can embed a PNG or reference a separate PNG. With **Separate PNG**, download both files and keep them together. Both options use the same frame at 1280 pixels wide.
3. For linear, radial or conic **Still** artwork, choose **Editable CSS** to adjust six colour variables. Compare the native gradient with the rendered frame in the dialog. CSS approximates the blending and omits grain.
4. **HTML** produces a standalone page. Procedural backgrounds use the studio's WebGL renderer and respect reduced motion.
5. **SVG** wraps a single PNG for procedural designs. Earlier layered projects retain their vector artwork.
6. **JSON** preserves editable project parameters for import.

Without WebGL the editor shows an approximation using the current palette. Formats that require a rendered image explain when capture is unavailable. JSON and editable Still CSS remain available.

## Run locally

Use Node.js 22.12 or newer.

```bash
npm ci
npm run dev
```

Vite starts at `http://localhost:8080` and chooses another port if needed.

```bash
npm run build
npm run preview
```

## Verify

```bash
npm run lint
npm test
npm run build
```

The build includes TypeScript validation. Unit tests cover document validation, palette operations, history, draft conflicts, project versions, geometry, contrast and export generation.

Install the Playwright engines once before running browser tests.

```bash
npx playwright install chromium webkit
npm run test:browser
```

The browser suite builds the app and runs it on a temporary local port with fresh Chromium and WebKit contexts. It checks tab closing order, context loss, PNG pixels and proportions, code downloads, project import, palette locks, headline previews, playback and mobile controls. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use an existing compatible Chromium executable.
