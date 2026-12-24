import type { GradientDocument } from "./types";

export const cobalt = [
	"#070b16",
	"#102148",
	"#244b99",
	"#4f86ce",
	"#a0c7e9",
	"#f0f7fa",
];
export const amber = [
	"#130c09",
	"#3a1c0d",
	"#8f4219",
	"#cd7b35",
	"#f2c68b",
	"#fff1d7",
];
export const rose = [
	"#1b101b",
	"#49233c",
	"#96546d",
	"#c88e9c",
	"#ead1cf",
	"#fff1e9",
];
export const jade = [
	"#071612",
	"#103e36",
	"#286c5b",
	"#62a88a",
	"#b9d9b5",
	"#eff6dd",
];
export const lilac = [
	"#10101b",
	"#32304b",
	"#6b648d",
	"#aaa3c4",
	"#dad5e9",
	"#f5f1fa",
];
export const pearl = [
	"#26303e",
	"#657a8c",
	"#98b2bc",
	"#c7d4d4",
	"#e8e6db",
	"#fbf5e9",
];
// Quiet ramps: a near-neutral dark, one hue between, and a warm light.
export const umber = [
	"#141210",
	"#29241f",
	"#574b41",
	"#9b8875",
	"#d8c6ac",
	"#fcf3e0",
];
export const aubergine = [
	"#131019",
	"#2a2534",
	"#594e60",
	"#98868d",
	"#d9c4b4",
	"#fdf2e0",
];
export const petrol = [
	"#10171b",
	"#212d32",
	"#4a595c",
	"#8d978f",
	"#cccab6",
	"#fbf3e0",
];
export const ember = [
	"#1b1618",
	"#352a2b",
	"#6c5852",
	"#a98f7f",
	"#dcc5ac",
	"#faf0df",
];
export const dusk = [
	"#2a3044",
	"#4b5167",
	"#7d7d8e",
	"#b3a7a8",
	"#dccabc",
	"#fbf1e2",
];
export const celadon = [
	"#5d7068",
	"#7f8f83",
	"#9faa9a",
	"#c0c8b5",
	"#dee1d0",
	"#fbf7ea",
];
export const FIELD_PALETTES = [
	cobalt,
	amber,
	rose,
	jade,
	lilac,
	pearl,
	umber,
	aubergine,
	petrol,
	ember,
	dusk,
	celadon,
];

export function shufflePalette(palette: string[], locks: boolean[]) {
	const options = FIELD_PALETTES.filter((candidate) =>
		palette.some(
			(color, i) => !locks[i] && color.toLowerCase() !== candidate[i],
		),
	);
	if (!options.length) return palette;
	const next = options[Math.floor(Math.random() * options.length)];
	return palette.map((color, i) => (locks[i] ? color : next[i]));
}

export function invertPalette(palette: string[], locks: boolean[]) {
	const movable = palette.filter((_, i) => !locks[i]).reverse();
	let position = 0;
	return palette.map((color, i) => (locks[i] ? color : movable[position++]));
}

/** Accept HEX lists from the clipboard, including lines copied from a design tool. */
export function pastePalette(
	input: string,
	palette: string[],
	locks: boolean[],
): { error: string } | { palette: string[] } {
	const parts = input.trim().split(/[\s,;]+/);
	if (parts.some((part) => !/^#?(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(part))) {
		return { error: "Use HEX colours such as #36c or #3366cc." };
	}
	const available = palette.filter((_, i) => !locks[i]).length;
	if (parts.length > available) {
		return {
			error: available
				? `Only ${available} unlocked ${available === 1 ? "swatch" : "swatches"} available.`
				: "Unlock a swatch to add colours.",
		};
	}
	const colors = parts.map((part) => {
		const value = part.replace(/^#/, "").toLowerCase();
		return `#${value.length === 3 ? value.replace(/./g, "$&$&") : value}`;
	});
	let position = 0;
	return {
		palette: palette.map((color, i) =>
			locks[i] || position >= colors.length ? color : colors[position++],
		),
	};
}

// Rotate in HSV so each unlocked colour retains its role in the ramp. Give
// neutrals a small tint so even a monochrome source offers six distinct options.
function rotateHue(hex: string, offset: number) {
	const [r, g, b] = [1, 3, 5].map((i) =>
		Number.parseInt(hex.slice(i, i + 2), 16),
	);
	const high = Math.max(r, g, b);
	const delta = high - Math.min(r, g, b);
	let hue = 0;
	if (delta) {
		if (high === r) hue = (g - b) / delta;
		else if (high === g) hue = (b - r) / delta + 2;
		else hue = (r - g) / delta + 4;
	}
	const value = Math.max(high, 22);
	const chroma = Math.max(delta, 8, value * 0.12);
	const channel = (shift: number) => {
		const k = (hue + offset + shift + 6) % 6;
		const fraction = Math.max(0, Math.min(k, 4 - k, 1));
		return Math.round(value - chroma * fraction)
			.toString(16)
			.padStart(2, "0");
	};
	return `#${channel(5)}${channel(3)}${channel(1)}`;
}

export function paletteVariations(doc: GradientDocument, locks: boolean[]) {
	const field = doc.field;
	if (!field || field.palette.every((_, i) => locks[i])) return [];
	// Offset the six equally spaced hues, keeping every option away from zero.
	const offset = 0.2 + Math.random() * 0.6;
	return Array.from({ length: 6 }, (_, index) => {
		const palette = field.palette.map((color, i) =>
			locks[i] ? color : rotateHue(color, index + offset),
		);
		return { ...doc, background: palette[0], field: { ...field, palette } };
	});
}
