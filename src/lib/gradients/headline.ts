import type { Headline } from "./types";

const FONT =
	'"Space Grotesk", "Avenir Next", "Segoe UI", system-ui, sans-serif';

export const shadeColor = (headline: Pick<Headline, "ink" | "opacity">) =>
	`rgba(${headline.ink === "light" ? "0, 0, 0" : "255, 255, 255"}, ${headline.opacity / 100})`;

/** The palette colours the headline can be read on once tinted. The gradient
 * shown without graphics support uses only these. */
export function readableColors(palette: string[], headline: Headline) {
	const light = headline.ink === "light";
	const readable = palette.filter((hex) => {
		const [r, g, b] = [1, 3, 5].map((i) => {
			const value = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
			const tinted =
				value + ((light ? 0 : 1) - value) * (headline.opacity / 100);
			return tinted <= 0.04045
				? tinted / 12.92
				: ((tinted + 0.055) / 1.055) ** 2.4;
		});
		const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
		const ratio = light ? 1.05 / (luminance + 0.05) : (luminance + 0.05) / 0.05;
		return ratio >= 4.5;
	});
	const plain = light ? "#000000" : "#ffffff";
	// A gradient needs two colours.
	return readable.length > 1
		? readable
		: [readable[0] ?? plain, readable[0] ?? plain];
}

/** Real text over the artwork. Sizes follow the box, so one rule covers phones
 * and desktops, and long headlines start smaller to stay inside it. */
export function headlineCss(headline: Headline, name: string) {
	const tall =
		headline.text.length > 55 || headline.text.split("\n").length > 3 ? 13 : 20;
	return `.${name}-stage { position: absolute; inset: 0; container-type: size; }
.${name}-shade { box-sizing: border-box; height: 100%; padding: 6cqh 6cqw; background: ${shadeColor(headline)}; }
.${name}-area { position: relative; height: 100%; container-type: size; }
.${name}-title { position: absolute; top: ${headline.y}%; width: 100%; margin: 0; transform: translateY(-${headline.y}%); color: ${headline.ink === "light" ? "#fff" : "#000"}; font: 500 min(10cqw, ${tall}cqh, 86px) / 1.04 ${FONT}; letter-spacing: -0.04em; text-align: ${headline.align}; text-wrap: balance; white-space: pre-line; overflow-wrap: anywhere; }`;
}
