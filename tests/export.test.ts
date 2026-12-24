import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import {
	ASPECT_RATIOS,
	canEncodeWebp,
	cloneDocument,
	codeBlob,
	createExportSession,
	DEFAULT_DOCUMENT,
	drawSnapshot,
	exportCode,
	exportDimensions,
	exportFileName,
	fieldDataUrl,
	fieldImageBlob,
	PRESETS,
	tailwindName,
} from "../src/lib/gradients/index";
import { stillCss } from "../src/lib/gradients/still";

test("export metadata follows actual image widths and leaves responsive formats unsized", () => {
	for (const aspectRatio of ASPECT_RATIOS) {
		const doc = { ...DEFAULT_DOCUMENT, aspectRatio };
		const [w, h] = aspectRatio.split(":").map(Number);
		const expected = (width: number) => ({
			width,
			height: Math.round((width * h) / w),
		});
		for (const format of ["css", "tailwind"] as const) {
			assert.deepEqual(exportDimensions(doc, format), expected(1280));
			assert.deepEqual(exportDimensions(doc, format, "linked"), expected(1280));
			assert.equal(exportDimensions(doc, format, "native"), null);
		}
		assert.deepEqual(exportDimensions(doc, "svg"), expected(1920));
		assert.deepEqual(
			exportDimensions(doc, "svg", "embedded", 3840),
			expected(1920),
		);
		assert.deepEqual(
			exportDimensions(doc, "png", "embedded", 3840),
			expected(3840),
		);
		assert.equal(exportDimensions(doc, "json"), null);
		assert.equal(exportDimensions(doc, "html"), null);
	}
});

test("separate image names are identical in the download and both code formats", () => {
	const doc = { ...DEFAULT_DOCUMENT, name: "  Café #32 & 'Blue' " };
	assert.equal(exportFileName(doc, "png"), "caf-32-blue.png");
	for (const format of ["css", "tailwind"] as const) {
		const code = exportCode(doc, format, "linked");
		assert.ok(code.includes(exportFileName(doc, "png")));
		assert.doesNotMatch(code, /data:image|&|'Blue'/);
	}
});

test("all Still variants generate editable CSS and Tailwind without WebGL", () => {
	const docs = PRESETS.filter((p) => p.document.field?.mode === "still").map(
		(p) => p.document,
	);
	assert.equal(new Set(docs.map((doc) => doc.field?.variant)).size, 3);
	for (const doc of docs) {
		const { variables, backgroundImage } = stillCss(doc);
		assert.deepEqual(Object.values(variables), doc.field?.palette);
		assert.ok(backgroundImage.startsWith(`${doc.field?.variant}-gradient(`));
		for (const format of ["css", "tailwind"] as const) {
			const code = exportCode(doc, format, "native");
			const own = (css: string) =>
				format === "css"
					? css
					: css.replaceAll("--colour-", `--color-${tailwindName(doc)}-`);
			assert.ok(code.includes(own(backgroundImage)));
			assert.doesNotMatch(
				code,
				/data:image|NaN|undefined|--colou?r-(\S*-)?7\b/,
			);
			for (const [variable, color] of Object.entries(variables)) {
				const name = own(variable);
				assert.ok(code.includes(`${name}: ${color}`));
				assert.ok(code.includes(`var(${name})`));
			}
			assert.equal(code.includes("@utility bg-"), format === "tailwind");
		}
	}
	const pattern = PRESETS.find((p) => p.document.field?.mode === "pattern");
	assert.ok(pattern);
	assert.throws(
		() => exportCode(pattern.document, "css", "native"),
		/soft gradient/,
	);
});

test("native Still geometry accounts for canvas shape, centre, angle and the conic seam", () => {
	const doc = cloneDocument(DEFAULT_DOCUMENT);
	assert.ok(doc.field);
	Object.assign(doc.field, {
		mode: "still",
		variant: "linear",
		x: 25,
		y: 50,
		angle: 90,
		softness: 100,
		spread: 20,
	});
	doc.aspectRatio = "16:9";
	const linear = stillCss(doc).backgroundImage;
	assert.match(linear, /linear-gradient\(270deg in oklab/);
	assert.match(linear, /var\(--colour-1\) 60.9375%/);
	assert.match(linear, /var\(--colour-6\) 89.0625%/);
	doc.field.variant = "radial";
	assert.match(stillCss(doc).backgroundImage, /ellipse 28.125% 50% at 25% 50%/);
	doc.field.variant = "conic";
	const conic = stillCss(doc).backgroundImage;
	assert.match(conic, /from 360deg at 25% 50%/);
	assert.match(conic, /var\(--colour-1\) 0%/);
	assert.match(conic, /var\(--colour-6\) 50%/);
	assert.match(conic, /var\(--colour-1\) 100%/);
	doc.field.softness = 0;
	assert.match(stillCss(doc).backgroundImage, /var\(--colour-1\) 10%/);
});

// Model WebGL loss around the browser's synchronous and asynchronous encoders.
// The actual renderer runs against the stub, including its creation and disposal.
test("snapshots retry once, fail closed, and reuse a valid frozen image across formats", async (t) => {
	let created = 0;
	let encoded = 0;
	let loseOnEncode = 0;
	let lost = false;
	const png = "data:image/png;base64,QUJD";
	function makeCanvas() {
		created++;
		lost = false;
		const canvas = {
			width: 300,
			height: 150,
			getContext: () => gl,
			toDataURL: () => {
				encoded++;
				if (loseOnEncode > 0) {
					loseOnEncode--;
					lost = true;
				}
				return png;
			},
			toBlob: (resolve: (value: Blob) => void) => {
				queueMicrotask(() => {
					if (loseOnEncode > 0) {
						loseOnEncode--;
						lost = true;
					}
					resolve(new Blob([lost ? "invalid" : "OK"]));
				});
			},
		};
		const gl = new Proxy(
			{
				isContextLost: () => lost,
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
	}
	const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
	Object.defineProperty(globalThis, "document", {
		configurable: true,
		value: { createElement: makeCanvas },
	});
	t.after(() => {
		if (previous) Object.defineProperty(globalThis, "document", previous);
		else Reflect.deleteProperty(globalThis, "document");
	});

	// Settle format detection first, so that only captures are counted.
	assert.equal(canEncodeWebp(), false);
	created = 0;
	encoded = 0;
	const session = createExportSession(DEFAULT_DOCUMENT);
	const css = session.code("css");
	assert.ok(css.includes(png));
	assert.ok(session.code("tailwind").includes(png));
	assert.equal(await codeBlob("css", css).text(), css);
	assert.equal(await (await session.blob(1280)).text(), "ABC");
	assert.equal(encoded, 1);
	lost = true;
	assert.equal(
		await (await fieldImageBlob(DEFAULT_DOCUMENT, 1920)).text(),
		"OK",
	);
	assert.equal(created, 2);
	loseOnEncode = 1;
	assert.equal(fieldDataUrl(DEFAULT_DOCUMENT, 160), png);
	assert.equal(created, 3);
	loseOnEncode = 2;
	await assert.rejects(
		fieldImageBlob(DEFAULT_DOCUMENT, 1920),
		/capture failed/,
	);
	assert.equal(created, 4);
	loseOnEncode = 2;
	assert.throws(() => fieldDataUrl(DEFAULT_DOCUMENT, 1920), /capture failed/);
	assert.equal(created, 6);
	const sizes: number[][] = [];
	drawSnapshot(DEFAULT_DOCUMENT, 0, 320, 245, {
		drawImage: (canvas: HTMLCanvasElement) =>
			sizes.push([canvas.width, canvas.height]),
	} as CanvasRenderingContext2D);
	assert.deepEqual(sizes, [[320, 245]]);

	// Isolate the exported script from all module scope and transpiler
	// helpers. A static frame should still be drawn with reduced motion.
	const listeners: Record<string, (event?: unknown) => void> = {};
	const canvas = {
		...makeCanvas(),
		clientWidth: 321,
		clientHeight: 187,
		style: { opacity: "" },
		addEventListener: (type: string, listener: () => void) => {
			listeners[type] = listener;
		},
	};
	const script = session
		.code("html")
		.match(/<script>([\s\S]*?)<\/script>/)?.[1];
	assert.ok(script);
	const ignore = () => {};
	runInNewContext(script, {
		document: { getElementById: () => canvas, addEventListener: ignore },
		matchMedia: () => ({ matches: true, addEventListener: ignore }),
		devicePixelRatio: 1,
		addEventListener: ignore,
		cancelAnimationFrame: ignore,
		requestAnimationFrame: (draw: (now: number) => void) => draw(1),
	});
	assert.deepEqual([canvas.width, canvas.height], [321, 187]);

	// A lost context shows the page behind it, asks for a new one and redraws.
	let kept = false;
	listeners.webglcontextlost({
		preventDefault: () => {
			kept = true;
		},
	});
	assert.equal(kept, true);
	assert.equal(canvas.style.opacity, "0");
	canvas.width = 0;
	listeners.webglcontextrestored();
	assert.equal(canvas.style.opacity, "");
	assert.equal(canvas.width, 321);
});
