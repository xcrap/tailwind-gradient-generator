# Gradient Generator

A browser studio for moving gradients, still colour studies and retro patterns. Built with React, TypeScript, Tailwind CSS and Vite.

## Create

1. In **Presets**, search by name or filter the gallery by style. Select a thumbnail to apply it. Use the heart to keep a favourite.
   Paste your brand colours into **Your colours** to see every preset in them. Each colour is kept exactly and locked, and the studio adds shades and tints around them.
2. Switch the same panel to **Adjust** to change the gradient type, colour, light, position, grain and motion. Each type is a thumbnail of your own artwork, so you see the result before you choose. Drag the handles or focus them and use the arrow keys. Switching back to **Presets** keeps your filters and edits. On a phone, the artwork stays large above the panel, which shows one control at a time. Tap the artwork to expand it.
3. Paste HEX colours such as `#36c #17365e #ea905d`. With nothing locked, up to three colours become the centre of a new six colour palette. Otherwise they fill the unlocked swatches in order. Point at a swatch and select its padlock to protect it. **Variations** shows six palettes on the same frame and applies your choice as one undoable edit. **Shuffle** changes colours while keeping the composition. **Remix** also changes the composition. Both sit beside the artwork and respect locks.
4. Choose an export ratio below the artwork to preview the crop. **Frame** switches between this ratio and filling the available space. **Clean preview** hides the controls. Press Escape to return. Still, Retro and Patterns are static. Moving styles start paused if the browser requests reduced motion.
5. Select the **T** button to try a headline. Adjust alignment, height, text colour and overlay strength. The contrast estimate uses the area occupied by each line on one still frame or seven samples over twelve seconds of motion. The weakest sample appears in the inspector. **Make readable** picks the text colour and the lightest overlay that reach 4.5:1. HTML and React exports can include the text.

Press `?` for keyboard shortcuts. `Space` plays or pauses, `S` shuffles, `R` remixes, `F` opens the clean preview, `E` exports and `L` copies a link. Single keys can be turned off in the same list.

## Save and reopen

The editor saves changed drafts in the current browser. Closing an idle tab leaves newer work intact. If two tabs edit the draft, look for a recovered version in **My gradients**.

Open **My gradients** beside **Export** in the top bar to save a named snapshot. Save again under the same name to add a version. You can duplicate a version, open it, delete it or compare any two versions at a shared aspect ratio. Deleting offers an undo until you close the dialog or save again. Changing the comparison ratio leaves both originals intact.

Drop an exported JSON file onto the editor or use **Import JSON**. Check the preview and name, then select **Save and open**. Earlier layered documents open with their layer controls. The original v1 draft storage key stays untouched.

**Copy link** puts the whole artwork in the URL fragment, so nothing is uploaded. Opening a link shows the shared gradient without touching your draft. Your first edit makes it your draft and moves the earlier one to **My gradients**. Opening a preset or project over unsaved edits keeps those edits there too.

Projects, drafts and favourites live in local storage for this site and browser profile. Export JSON to keep a backup, move to a different device or work around disabled or full storage.

## Export

Opening **Export** freezes the frame while you switch formats. Choose **Use on a site**, **Save an image** or **Keep editing**. The dialog shows the artwork and the output size, and shortens image data so the code around it can be read. Copy and download include the complete code.

1. **WebP** and **PNG** capture a frame at widths from 1280 to 3840 pixels. WebP is around a hundredth of the size with light grain. PNG keeps every speck of grain.
2. **Tailwind v4** produces CSS for your main stylesheet: a `bg-*` utility named after the artwork and its six palette colours as theme variables. **CSS** produces one class. Both can embed an image or reference a separate file. With **Separate image**, download both files and keep them together. Both options use the same WebP frame at 1920 pixels wide. Browsers that cannot encode WebP use a PNG at 1280 pixels wide.
3. **CSS gradients** need no image and take under a kilobyte. Linear, radial and conic **Still** artwork keeps six colour variables to edit. Soft moving styles are fitted to the frame with up to four layered gradients. Compare them with the rendered frame in the dialog, which reports the average difference. CSS omits grain and softens folds and rings. Retro and Patterns need an image.
4. **React** produces one component file with no other packages. It accepts `className`, `style` and children, and works with server rendering. **HTML** produces a standalone page. Both use the studio's WebGL renderer, pause off screen, respect reduced motion and show a plain gradient while graphics are unavailable.
5. **Looping MP4** renders each frame of a 6, 10 or 20 second loop at 30 frames per second. The motion swings out and back, so the last frame meets the first. **Movement** sets how far the picture travels. It needs a browser that can encode H.264. Chrome keeps every frame at one quality. Safari needs a higher bitrate, so its files are larger.
6. With a headline in place, **Include the headline** adds it to HTML and React as real text. The export raises the overlay if needed, checked over the whole loop at desktop, tablet and phone sizes.
7. **SVG** wraps a single PNG for procedural designs. Earlier layered projects retain their vector artwork.
8. **JSON** preserves editable project parameters for import.

Without WebGL the editor shows an approximation using the current palette. Formats that require a rendered image explain when capture is unavailable. JSON and CSS gradients for Still artwork remain available.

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
