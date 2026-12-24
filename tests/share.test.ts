import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
	decodeShare,
	encodeShare,
	MAX_SHARE_LENGTH,
} from "../src/components/studio/share";
import {
	loadVersions,
	sameArtwork,
	saveVersion,
	stashEdits,
} from "../src/components/studio/storage";
import { createLayer, PRESETS, validateDocument } from "../src/lib/gradients";

const open = (fragment: string | null) => {
	assert.ok(fragment);
	const result = decodeShare(`#${fragment}`);
	assert.equal(result.status, "ok");
	return result.status === "ok" ? result.doc : null;
};

test("every preset survives a trip through a short link", () => {
	for (const { document } of PRESETS) {
		const fragment = encodeShare(document);
		const copy = open(fragment);
		const expected = validateDocument(document);
		assert.deepEqual(copy?.field, expected?.field);
		for (const key of ["name", "background", "grain", "aspectRatio"] as const)
			assert.equal(copy?.[key], expected?.[key]);
		assert.ok(fragment && fragment.length < 320, `${fragment?.length}`);
	}
});

test("links keep edits, the visible frame and names with symbols", () => {
	const doc = structuredClone(PRESETS[0].document);
	assert.ok(doc.field);
	doc.name = "Été & café #2 + 100% 🌅";
	doc.aspectRatio = "9:16";
	Object.assign(doc.field, { x: 33.333333, phase: 12.34567, seed: 0 });
	const copy = open(encodeShare(doc));
	assert.equal(copy?.name, doc.name);
	assert.equal(copy?.aspectRatio, "9:16");
	assert.equal(copy?.field?.x, 33.33);
	assert.equal(copy?.field?.phase, 12.346);
	assert.equal(copy?.field?.seed, 0);
});

test("layered scenes round trip and oversized ones refuse to make a link", () => {
	const doc = structuredClone(PRESETS[0].document);
	delete doc.field;
	doc.layers = Array.from({ length: 24 }, (_, i) =>
		createLayer("beam", `layer-${i}`),
	);
	assert.deepEqual(open(encodeShare(doc)), validateDocument(doc));
	for (const layer of doc.layers) layer.name = "🌅".repeat(200);
	assert.equal(encodeShare(doc), null);
});

test("a link keeps the look it was made with, old or new", () => {
	const doc = structuredClone(PRESETS[0].document);
	assert.ok(doc.field);
	assert.equal(open(encodeShare(doc))?.field?.look, 2);
	delete doc.field.look;
	assert.equal(open(encodeShare(doc))?.field?.look, undefined);
});

test("untrusted links are bounded, clamped or rejected", () => {
	const beam = PRESETS.find((p) => p.document.field?.mode === "beam");
	const good = encodeShare(beam?.document ?? PRESETS[0].document) ?? "";
	assert.equal(decodeShare("").status, "none");
	assert.equal(decodeShare("#gp-presets").status, "none");
	for (const bad of [
		good.replace("g=1", "g=2"),
		good.replace("mode=beam", "mode=laser"),
		good.replace("mode=beam", "mode=still&variant=waves"),
		good.replace(/colors=[^&]+/, "colors=ff0000"),
		good.replace(/colors=\w{6}/, "colors=url(x)"),
		"g=1",
		"g=1&layers=%%%",
		"g=1&layers=bnVsbA",
		`${good}&pad=${"a".repeat(MAX_SHARE_LENGTH)}`,
	])
		assert.equal(decodeShare(`#${bad}`).status, "invalid", bad.slice(0, 60));
	const doc = open(
		good
			.replace(/angle=[^&]+/, "angle=1e99")
			.replace(/speed=[^&]+/, "speed=NaN")
			.replace(/name=[^&]+/, `name=${encodeURIComponent("a\u202Eb\u0000c")}`),
	);
	assert.equal(doc?.field?.angle, 180);
	assert.equal(doc?.field?.speed, 22);
	assert.equal(doc?.name, "a b c");
});

const values = new Map<string, string>();
beforeEach(() => {
	values.clear();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			localStorage: {
				get length() {
					return values.size;
				},
				key: (i: number) => [...values.keys()][i] ?? null,
				getItem: (key: string) => values.get(key) ?? null,
				setItem: (key: string, value: string) => values.set(key, value),
				removeItem: (key: string) => values.delete(key),
			},
		},
	});
});

test("replaced edits are kept once, and browsing untouched presets keeps nothing", () => {
	const original = PRESETS[0].document;
	const paused = structuredClone(original);
	assert.ok(paused.field);
	paused.field.phase = 4;
	paused.aspectRatio = "1:1";
	assert.ok(sameArtwork(original, paused));
	const snapshot = { document: paused, presetId: PRESETS[0].id };
	assert.equal(stashEdits(snapshot, original), "unchanged");
	paused.field.angle += 10;
	assert.equal(stashEdits(snapshot, original), "kept");
	assert.equal(stashEdits(snapshot, original), "unchanged");
	assert.equal(loadVersions().length, 1);
	assert.equal(loadVersions()[0].recovered, true);
	paused.field.angle += 10;
	saveVersion(snapshot);
	assert.equal(stashEdits(snapshot, null), "unchanged");
});
