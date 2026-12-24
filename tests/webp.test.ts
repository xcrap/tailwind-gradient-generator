import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createExportSession,
	exportDimensions,
	fieldImageBlob,
	type GradientDocument,
	PRESETS,
	siteImage,
	webpQuality,
} from "../src/lib/gradients/index";

const COBALT = PRESETS.find((p) => p.id === "cobalt-veil")
	?.document as GradientDocument;

// Support is detected once per page, so this browser gets its own test process.
test("site code uses WebP where the browser can encode it", async (t) => {
	const requests: [string, number | undefined][] = [];
	let blobType = "image/webp";
	Object.defineProperty(globalThis, "document", {
		configurable: true,
		value: {
			createElement: () => {
				const canvas = {
					width: 300,
					height: 150,
					getContext: () => gl,
					toDataURL: (type: string, quality?: number) => {
						requests.push([type, quality]);
						return `data:${type};base64,QUJD`;
					},
					toBlob: (
						resolve: (value: Blob) => void,
						type: string,
						quality?: number,
					) => {
						requests.push([type, quality]);
						resolve(new Blob(["OK"], { type: blobType }));
					},
				};
				const gl = new Proxy(
					{
						isContextLost: () => false,
						NO_ERROR: 0,
						getError: () => 0,
						get drawingBufferWidth() {
							return canvas.width;
						},
						get drawingBufferHeight() {
							return canvas.height;
						},
					},
					{ get: (target, key) => Reflect.get(target, key) ?? (() => true) },
				);
				return canvas;
			},
		},
	});
	t.after(() => Reflect.deleteProperty(globalThis, "document"));

	assert.deepEqual(siteImage(), { format: "webp", width: 1920 });
	assert.equal(exportDimensions(COBALT, "css")?.width, 1920);
	const session = createExportSession(COBALT);
	assert.match(session.code("css"), /url\("data:image\/webp;base64,QUJD"\)/);
	assert.match(session.code("css", "linked"), /url\("\.\/cobalt-veil\.webp"\)/);
	// SVG files are mostly opened in design tools, which may not read WebP.
	assert.match(session.code("svg"), /data:image\/png;base64/);
	assert.equal((await session.blob(1920, "webp")).type, "image/webp");

	// Light grain is only a dither. Visible grain asks for a higher quality.
	assert.deepEqual([webpQuality(9), webpQuality(25)], [0.9, 0.95]);
	requests.length = 0;
	await fieldImageBlob({ ...COBALT, grain: 60 }, 1920, "webp");
	assert.deepEqual(requests, [["image/webp", 0.95]]);

	blobType = "image/png";
	await assert.rejects(
		fieldImageBlob(COBALT, 1920, "webp"),
		/cannot save WebP/,
	);
});
