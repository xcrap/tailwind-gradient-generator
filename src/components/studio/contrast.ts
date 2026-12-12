export type Ink = "light" | "dark";
export type TextArea = {
	left: number;
	top: number;
	right: number;
	bottom: number;
};

const fromSRGB = Array.from({ length: 256 }, (_, value) => {
	const c = value / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** Conservative minimum for the rectangles occupied by the lines of text.
 * The optional preview overlay is already composited onto the background. */
export function minimumContrast(
	{ width, height, data }: Pick<ImageData, "width" | "height" | "data">,
	boxes: TextArea[],
	ink: Ink,
) {
	let min = Infinity;
	for (const rect of boxes) {
		const x0 = Math.max(0, Math.floor(rect.left)),
			x1 = Math.min(width, Math.ceil(rect.right));
		const y0 = Math.max(0, Math.floor(rect.top)),
			y1 = Math.min(height, Math.ceil(rect.bottom));
		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				const i = 4 * (y * width + x);
				const light =
					0.2126 * fromSRGB[data[i]] +
					0.7152 * fromSRGB[data[i + 1]] +
					0.0722 * fromSRGB[data[i + 2]];
				const ratio =
					ink === "light" ? 1.05 / (light + 0.05) : (light + 0.05) / 0.05;
				min = Math.min(min, ratio);
			}
		}
	}
	return Number.isFinite(min) ? min : null;
}
