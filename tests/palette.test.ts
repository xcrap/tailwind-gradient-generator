import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createLayer,
	randomizeDocument,
	remixDocument,
	validateDocument,
} from "../src/lib/gradients/model";
import {
	FIELD_PALETTES,
	invertPalette,
	paletteVariations,
	pastePalette,
} from "../src/lib/gradients/palette";

test("preset startup works without randomUUID and accepts a supplied layer ID", async () => {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
	assert.ok(descriptor);
	const getRandomValues = crypto.getRandomValues.bind(crypto);
	try {
		// Presets have their own fixed IDs and need no randomness at all.
		Object.defineProperty(globalThis, "crypto", {
			configurable: true,
			value: {},
		});
		const { PRESETS } = await import("../src/lib/gradients/presets");
		for (const { document } of PRESETS) {
			assert.equal(document.layers[0].id, "legacy-preview");
		}
		assert.equal(createLayer("beam", "spotlight").id, "spotlight");
		Object.defineProperty(globalThis, "crypto", {
			configurable: true,
			value: { getRandomValues },
		});
		assert.notEqual(createLayer().id, createLayer().id);
	} finally {
		Object.defineProperty(globalThis, "crypto", descriptor);
	}
});

async function namedArtwork() {
	const { DEFAULT_DOCUMENT } = await import("../src/lib/gradients/presets");
	const doc = structuredClone(DEFAULT_DOCUMENT);
	assert.ok(doc.field);
	doc.name = "My cover";
	doc.aspectRatio = "9:16";
	doc.field.phase = 0.217;
	doc.field.seed = 11;
	return doc;
}

test("shuffle changes only colour and cannot repeat the current palette with one unlocked swatch", async () => {
	const doc = await namedArtwork();
	for (const palette of FIELD_PALETTES) {
		doc.field.palette = [...palette];
		doc.background = palette[0];
		const saved = structuredClone(doc);
		for (let free = 0; free < 6; free++) {
			const locks = palette.map((_, i) => i !== free);
			const next = randomizeDocument(doc, locks);
			assert.ok(next.field);
			assert.notEqual(next.field.palette[free], palette[free]);
			const expected = structuredClone(doc);
			expected.field.palette[free] = next.field.palette[free];
			expected.background = expected.field.palette[0];
			assert.deepEqual(next, expected);
		}
		assert.equal(randomizeDocument(doc, Array(6).fill(true)), doc);
		assert.deepEqual(doc, saved);
	}
});

test("HEX paste validates the whole list and fills only unlocked positions", () => {
	const palette = FIELD_PALETTES[0];
	const locks = [true, false, true, false, false, true];
	assert.deepEqual(pastePalette("#AbC, 0099Cc\nFeD", palette, locks), {
		palette: [
			palette[0],
			"#aabbcc",
			palette[2],
			"#0099cc",
			"#ffeedd",
			palette[5],
		],
	});
	for (const input of [
		"",
		"#abcff",
		"green",
		"#ffffff #12345678",
		"aaa bbb ccc ddd",
	]) {
		assert.ok("error" in pastePalette(input, palette, locks), input);
	}
	assert.deepEqual(invertPalette(palette, locks), [
		palette[0],
		palette[4],
		palette[2],
		palette[3],
		palette[1],
		palette[5],
	]);
});

test("six distinct previews share one composition and preserve locked colours, including monochrome input", async () => {
	const doc = await namedArtwork();
	const locks = [true, true, false, true, true, true];
	for (const source of [
		...FIELD_PALETTES,
		Array(6).fill("#000000"),
		Array(6).fill("#ffffff"),
	]) {
		doc.field.palette = [...source];
		doc.background = source[0];
		const saved = structuredClone(doc);
		const choices = paletteVariations(doc, locks);
		assert.equal(choices.length, 6);
		assert.equal(
			new Set(choices.map((choice) => choice.field.palette[2])).size,
			6,
		);
		for (const choice of choices) {
			assert.ok(choice.field);
			assert.notEqual(choice.field.palette[2], source[2]);
			const expected = structuredClone(doc);
			expected.field.palette[2] = choice.field.palette[2];
			assert.deepEqual(choice, expected);
			assert.deepEqual(validateDocument(choice), choice);
		}
		assert.deepEqual(doc, saved);
	}
	assert.deepEqual(paletteVariations(doc, Array(6).fill(true)), []);
});

test("remix changes composition while preserving name, ratio and locks", async () => {
	const doc = await namedArtwork();
	const mixed = remixDocument(doc, [true, true]);
	assert.ok(mixed.field);
	assert.equal(mixed.name, doc.name);
	assert.equal(mixed.aspectRatio, doc.aspectRatio);
	assert.equal(mixed.field.phase, 0);
	assert.notEqual(mixed.field.seed, doc.field.seed);
	assert.deepEqual(
		mixed.field.palette.slice(0, 2),
		doc.field.palette.slice(0, 2),
	);
	assert.deepEqual(validateDocument(mixed), mixed);
});
