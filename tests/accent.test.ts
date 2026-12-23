import assert from "node:assert/strict";
import { test } from "node:test";
import { artworkAccent } from "../src/components/studio/accent";
import { PRESETS } from "../src/lib/gradients";

const PANEL = "#19191e";

function luminance(hex: string) {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
}

const EXTREMES = [
	["#000000", "#010101", "#020202", "#030303", "#040404", "#050505"],
	["#ffffff", "#fefefe", "#fdfdfd", "#fcfcfc", "#fbfbfb", "#fafafa"],
	["#0000ff"],
	["#ffff00"],
	["#ff0000"],
	["#00ff00"],
	["#ff00ff"],
	["#080010"],
	[],
	["not a colour"],
];

test("the artwork accent is readable on the panel and under its ink", () => {
	const palettes = [
		...PRESETS.map(({ document }) => document.field?.palette ?? []),
		...EXTREMES,
	];
	for (const palette of palettes) {
		const { base, strong, ink } = artworkAccent(palette);
		for (const color of [base, strong, ink])
			assert.match(color, /^#[\da-f]{6}$/, palette.join());
		for (const color of [base, strong]) {
			assert.ok(contrast(color, PANEL) >= 7, `${color} on panel`);
			assert.ok(contrast(color, ink) >= 7, `${ink} on ${color}`);
		}
	}
});

test("greyscale artwork gets a neutral accent and vivid artwork keeps its hue", () => {
	const grey = artworkAccent(["#000000", "#777777", "#ffffff"]).base;
	assert.equal(grey.slice(1, 3), grey.slice(3, 5));
	assert.equal(grey.slice(3, 5), grey.slice(5, 7));
	const channels = (hex: string) =>
		[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
	const [r, , b] = channels(artworkAccent(["#130c09", "#cd7b35"]).base);
	assert.ok(r > b + 40);
	const [r2, , b2] = channels(artworkAccent(["#070b16", "#244b99"]).base);
	assert.ok(b2 > r2 + 40);
});
