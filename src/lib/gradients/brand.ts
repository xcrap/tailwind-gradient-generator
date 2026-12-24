/** Build a six colour ramp around a few brand colours. */

type Lab = [number, number, number];

// Lightness of the preset ramps, from Shadow to Light.
const RAMP = [0.15, 0.3, 0.47, 0.65, 0.82, 0.96];
export const MAX_BRAND_COLORS = 6;

function toLab(hex: string): Lab {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}

function toRgb([L, a, b]: Lab) {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	];
}

function toHex([L, a, b]: Lab) {
	const inGamut = (scale: number) =>
		toRgb([L, a * scale, b * scale]).every((c) => c > -1e-4 && c < 1.0001);
	// Give up chroma rather than hue when a shade falls outside sRGB.
	let scale = 1;
	if (!inGamut(1)) {
		let high = 1;
		scale = 0;
		for (let i = 0; i < 16; i++) {
			const middle = (scale + high) / 2;
			if (inGamut(middle)) scale = middle;
			else high = middle;
		}
	}
	return `#${toRgb([L, a * scale, b * scale])
		.map((value) => {
			const c = Math.min(1, Math.max(0, value));
			const srgb = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
			return Math.round(srgb * 255)
				.toString(16)
				.padStart(2, "0");
		})
		.join("")}`;
}

/** Find HEX colours anywhere in pasted text, such as a line of brand notes. */
export function findColors(text: string): string[] {
	const found = text.match(
		/(?<![\w#])(?:#(?:[\da-f]{6}|[\da-f]{3})|[\da-f]{6})(?!\w)/gi,
	);
	const colors = (found ?? []).map((match) => {
		const value = match.replace("#", "").toLowerCase();
		return `#${value.length === 3 ? value.replace(/./g, "$&$&") : value}`;
	});
	return [...new Set(colors)].slice(0, MAX_BRAND_COLORS);
}

/** Choose increasing slots whose usual lightness is closest to each colour. */
function chooseSlots(lightness: number[]) {
	let best: number[] = [];
	let lowest = Number.POSITIVE_INFINITY;
	const visit = (slots: number[], cost: number) => {
		if (slots.length === lightness.length) {
			if (cost < lowest) {
				best = slots;
				lowest = cost;
			}
			return;
		}
		for (let i = (slots[slots.length - 1] ?? -1) + 1; i < RAMP.length; i++)
			visit([...slots, i], cost + (RAMP[i] - lightness[slots.length]) ** 2);
	};
	visit([], 0);
	return best;
}

/**
 * Every brand colour appears exactly, ordered from dark to light. The other
 * swatches are shades of the darkest, tints of the lightest and blends between.
 */
export function brandPalette(colors: string[]) {
	const brand = colors
		.slice(0, MAX_BRAND_COLORS)
		.map((hex) => ({ hex, lab: toLab(hex) }))
		.sort((a, b) => a.lab[0] - b.lab[0]);
	const slots = chooseSlots(brand.map(({ lab }) => lab[0]));
	const first = slots[0];
	const last = slots[slots.length - 1];
	const palette = RAMP.map((target, i) => {
		const exact = slots.indexOf(i);
		if (exact >= 0) return brand[exact].hex;
		if (i < first || i > last) {
			const shade = i < first;
			const [L, a, b] = (shade ? brand[0] : brand[brand.length - 1]).lab;
			// Keep steps even when a brand colour is already very dark or light.
			const next = shade
				? Math.min(target, (L * (i + 1)) / (first + 1))
				: Math.max(target, L + ((1 - L) * (i - last)) / (6 - last));
			const chroma = shade
				? (next / Math.max(L, 0.01)) ** 0.8
				: ((1 - next) / Math.max(1 - L, 0.01)) ** 0.9;
			return toHex([next, a * chroma, b * chroma]);
		}
		const after = slots.findIndex((slot) => slot > i);
		const from = brand[after - 1].lab;
		const to = brand[after].lab;
		const mix = (i - slots[after - 1]) / (slots[after] - slots[after - 1]);
		const blend = (x: number, y: number) => x + (y - x) * mix;
		if (Math.abs(mix - 0.5) < 0.01)
			return toHex([0, 1, 2].map((k) => blend(from[k], to[k])) as Lab);
		// Opposite hues blend to mud, so lean on the nearer brand colour.
		const [, a, b] = mix < 0.5 ? from : to;
		const chroma = blend(
			Math.hypot(from[1], from[2]),
			Math.hypot(to[1], to[2]),
		);
		const scale = chroma / Math.max(Math.hypot(a, b), 0.02);
		return toHex([blend(from[0], to[0]), a * scale, b * scale]);
	});
	return { palette, locks: RAMP.map((_, i) => slots.includes(i)) };
}
