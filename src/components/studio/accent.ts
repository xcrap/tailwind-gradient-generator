/** The studio has no brand colour of its own: its accent is the light of the
 * artwork on screen. Hue comes from the palette, lightness is fixed, so the
 * contrast against the panel and against the button ink never depends on it. */
const LIGHTNESS = 0.82;
const MAX_CHROMA = 0.105;
/** Below this a hue is noise, so the accent stays neutral. */
const MIN_CHROMA = 0.022;

type Triple = [number, number, number];

const toLinear = (c: number) =>
	c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const toGamma = (c: number) =>
	c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

function toOklab(hex: string): Triple {
	const [r, g, b] = [1, 3, 5].map((i) =>
		toLinear(Number.parseInt(hex.slice(i, i + 2), 16) / 255),
	);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}

function toLinearRgb(lightness: number, chroma: number, hue: number): Triple {
	const a = chroma * Math.cos(hue);
	const b = chroma * Math.sin(hue);
	const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	];
}

/** Gives up chroma, never lightness, until the colour fits sRGB. */
function toHex(lightness: number, chroma: number, hue: number) {
	let c = chroma;
	let rgb = toLinearRgb(lightness, c, hue);
	while (c > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) {
		c = Math.max(0, c - 0.005);
		rgb = toLinearRgb(lightness, c, hue);
	}
	return `#${rgb
		.map((v) =>
			Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

export interface Accent {
	base: string;
	strong: string;
	/** Text on top of `base` and `strong`. */
	ink: string;
}

export function artworkAccent(palette: readonly string[]): Accent {
	let chroma = 0;
	let hue = 0;
	let best = -1;
	for (const color of palette) {
		if (!/^#[\da-f]{6}$/i.test(color)) continue;
		const [l, a, b] = toOklab(color);
		const c = Math.hypot(a, b);
		// A vivid mid-tone names the artwork better than a deep shadow.
		const score = c * (1 - Math.abs(l - 0.62));
		if (score <= best) continue;
		best = score;
		chroma = c;
		hue = Math.atan2(b, a);
	}
	// Without a hue the same lightness reads as a disabled grey, so go near white.
	if (chroma < MIN_CHROMA)
		return {
			base: toHex(0.92, 0, 0),
			strong: toHex(0.98, 0, 0),
			ink: toHex(0.21, 0, 0),
		};
	const c = Math.min(chroma, MAX_CHROMA);
	return {
		base: toHex(LIGHTNESS, c, hue),
		strong: toHex(0.9, c * 0.6, hue),
		ink: toHex(0.21, Math.min(c, 0.035), hue),
	};
}
