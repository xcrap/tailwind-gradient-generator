import assert from "node:assert/strict";
import { test } from "node:test";
import {
	minimumContrast,
	readableOpacity,
} from "../src/components/studio/contrast";
import {
	cloneDocument,
	componentName,
	DEFAULT_DOCUMENT,
	exportCode,
	exportFileName,
	FIELD_MODES,
	type FieldRenderer,
	fieldFragment,
	HEADLINE_LOOP,
	type Headline,
	headlineCss,
	loopPhase,
	type Movement,
	measureReach,
	playReach,
	readableColors,
	videoSize,
	writeMp4,
} from "../src/lib/gradients/index";

const HEADLINE: Headline = {
	text: "Light </style><b>& air</b>",
	ink: "light",
	align: "left",
	y: 100,
	opacity: 35,
};

test("a loop ends where it began, at the same pace, and averages live speed", () => {
	const live = 40 * 0.0065;
	for (const seconds of [6, 10, 20]) {
		const reach = playReach(40, seconds);
		const at = (progress: number) => loopPhase(3, reach, progress);
		assert.ok(Math.abs(at(1) - at(0)) < 1e-9);
		assert.equal(at(0), 3);
		// Pace just before the seam equals pace just after it.
		const step = 1e-4;
		assert.ok(Math.abs(at(1) - at(1 - step) - (at(step) - at(0))) < 1e-9);
		let travelled = 0;
		for (let i = 0; i < 1000; i++)
			travelled += Math.abs(at((i + 1) / 1000) - at(i / 1000));
		assert.ok(Math.abs(travelled / seconds / live - 1) < 0.001);
	}
});

test("each style's shader holds only its own drawing code and no comments", () => {
	const sources = FIELD_MODES.map(fieldFragment);
	assert.equal(new Set(sources).size, FIELD_MODES.length);
	for (const source of sources) {
		assert.doesNotMatch(source, /\/\//);
		assert.match(source, /^precision highp float;/);
		assert.equal(source.split("{").length, source.split("}").length);
	}
	assert.doesNotMatch(fieldFragment("beam"), /vec3 (glow|plane|dye)/);
	assert.ok(fieldFragment("beam").length < 5000);
});

test("video motion travels until the picture has visibly changed", () => {
	// A stand-in picture whose every pixel brightens by `rate` per phase.
	const travel = (rate: number, movement: Movement, seconds = 10) => {
		let shown = 0;
		const renderer = {
			gl: {
				readPixels: (...args: unknown[]) =>
					(args[6] as Uint8Array).forEach((_, i, pixels) => {
						pixels[i] = i % 4 === 3 ? 255 : shown;
					}),
			},
			render: (_: unknown, phase: number) => {
				shown = 100 + phase * rate;
			},
		} as unknown as FieldRenderer;
		return measureReach(DEFAULT_DOCUMENT, movement, seconds, renderer);
	};
	const [gentle, flowing, lively] = (
		["gentle", "flowing", "lively"] as const
	).map((movement) => travel(10, movement));
	assert.ok(gentle < flowing && flowing < lively);
	// Slow styles go further for the same visible movement, up to a limit.
	assert.ok(travel(5, "flowing") > flowing * 1.5);
	assert.equal(travel(0, "flowing", 6), 0.5 * 6);
	assert.ok(travel(0, "lively") > travel(0, "flowing"));
});

function boxes(data: Uint8Array, from = 0, to = data.length) {
	const view = new DataView(data.buffer, data.byteOffset);
	const found: Record<string, { start: number; end: number }> = {};
	for (let at = from; at < to; ) {
		const size = view.getUint32(at);
		const type = String.fromCharCode(...data.subarray(at + 4, at + 8));
		found[type] = { start: at + 8, end: at + size };
		at += size;
	}
	return found;
}

test("MP4 files put the index first and point it at the picture data", () => {
	const track = {
		width: 1920,
		height: 1080,
		fps: 30,
		description: Uint8Array.of(1, 100, 0, 51),
	};
	const sample = (value: number, index: number) => ({
		data: new Uint8Array(4).fill(value),
		key: index === 0,
		index,
	});
	const file = writeMp4({
		...track,
		samples: [sample(7, 0), sample(8, 1), sample(9, 2)],
	});
	const top = boxes(file);
	assert.deepEqual(Object.keys(top), ["ftyp", "moov", "mdat"]);
	const open = (data: Uint8Array, path: string[]) =>
		path.reduce((area, name) => boxes(data, area.start, area.end)[name], {
			start: 0,
			end: data.length,
		});
	const table = ["moov", "trak", "mdia", "minf", "stbl"];
	const view = new DataView(file.buffer);
	assert.equal(
		view.getUint32(open(file, [...table, "stco"]).start + 8),
		top.mdat.start,
	);
	assert.equal(file[top.mdat.start], 7);
	assert.equal(top.mdat.end, file.length);
	assert.equal(open(file, [...table, "ctts"]), undefined);
	assert.equal(open(file, ["moov", "trak", "edts"]), undefined);

	// Encoders that reorder frames need display times and no gap at the start.
	const reordered = writeMp4({
		...track,
		samples: [sample(1, 0), sample(3, 2), sample(2, 1)],
	});
	const times = open(reordered, [...table, "ctts"]).start;
	const read = new DataView(reordered.buffer);
	const shifts = [0, 1, 2].map((i) => read.getUint32(times + 12 + i * 8));
	assert.deepEqual(shifts, [1, 2, 0]);
	const edit = open(reordered, ["moov", "trak", "edts", "elst"]).start;
	assert.equal(read.getUint32(edit + 12), 1);
});

test("without graphics the headline sits only on colours it can be read on", () => {
	const palette = ["#101820", "#2a4a6a", "#8899aa", "#ffffff"];
	const at = (ink: "light" | "dark", opacity: number) =>
		readableColors(palette, { ...HEADLINE, ink, opacity });
	assert.deepEqual(at("light", 0), ["#101820", "#2a4a6a"]);
	assert.deepEqual(at("light", 100), palette);
	assert.deepEqual(at("dark", 0), ["#8899aa", "#ffffff"]);
	assert.deepEqual(readableColors(["#ffffff"], { ...HEADLINE, opacity: 0 }), [
		"#000000",
		"#000000",
	]);
	const doc = cloneDocument(DEFAULT_DOCUMENT);
	doc.field.palette = [...palette, "#ffffff", "#ffffff"];
	const html = exportCode(doc, "html", undefined, { ...HEADLINE, opacity: 0 });
	assert.doesNotMatch(html.match(/\.hero\{[^}]+\}/)?.[0] ?? "", /#ffffff/);
});

test("video sizes are even and follow the longer side", () => {
	const doc = cloneDocument(DEFAULT_DOCUMENT);
	doc.aspectRatio = "16:9";
	assert.deepEqual(videoSize(doc, 1920), { width: 1920, height: 1080 });
	doc.aspectRatio = "9:16";
	assert.deepEqual(videoSize(doc, 1280), { width: 720, height: 1280 });
	doc.aspectRatio = "21:9";
	const { width, height } = videoSize(doc, 1280);
	assert.deepEqual([width % 2, height % 2], [0, 0]);
});

test("the lightest readable tint passes and one percent less does not", () => {
	const data = new Uint8ClampedArray(20 * 20 * 4).fill(200);
	const image = { width: 20, height: 20, data } as ImageData;
	const lines = [{ left: 2, right: 18, top: 5, bottom: 12 }];
	const opacity = readableOpacity([{ image, lines }], "light", 4.5);
	assert.ok(opacity > 0 && opacity < 100);
	const at = (value: number) =>
		minimumContrast(image, lines, "light", value) ?? 0;
	assert.ok(at(opacity) >= 4.5);
	assert.ok(at(opacity - 1) < 4.5);
	assert.equal(readableOpacity([{ image, lines }], "dark", 4.5), 0);
});

test("React exports are one file with a safe name and no other packages", () => {
	const doc = cloneDocument(DEFAULT_DOCUMENT);
	doc.name = "2 */ alert(1) moons";
	assert.match(componentName(doc), /^[A-Z][A-Za-z0-9]*$/);
	assert.equal(exportFileName(doc, "react"), `${componentName(doc)}.tsx`);
	const code = exportCode(doc, "react");
	assert.deepEqual(
		[...code.matchAll(/from "([^"]+)"/g)].map(([, name]) => name),
		["react"],
	);
	assert.equal(code.match(/\/\*[\s\S]*?\*\//)?.[0].includes("*/ alert"), false);
	assert.match(code, /^"use client";$/m);
	assert.match(code, /const loop=0;/);
	assert.doesNotMatch(code, /<h1/);
});

test("a headline travels as escaped text, with motion that stays in bounds", () => {
	const html = exportCode(DEFAULT_DOCUMENT, "html", undefined, HEADLINE);
	assert.match(html, /<h1 class="hero-title">Light &lt;\/style&gt;&lt;b&gt;/);
	assert.ok(html.includes(headlineCss(HEADLINE, "hero")));
	assert.ok(html.includes(`const loop=${HEADLINE_LOOP};`));
	assert.match(html, /rgba\(0, 0, 0, 0\.35\)/);
	const react = exportCode(DEFAULT_DOCUMENT, "react", undefined, HEADLINE);
	assert.ok(
		react.includes(`const headline = ${JSON.stringify(HEADLINE.text)};`),
	);
	assert.match(react, />\{headline\}<\/h1>/);
});
