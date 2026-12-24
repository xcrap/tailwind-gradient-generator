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

type Pixels = Pick<ImageData, "width" | "height" | "data">;

/** Conservative minimum for the rectangles occupied by the lines of text.
 * `opacity` (0 to 100) adds a tint of the opposite ink over the background,
 * unless one is already composited onto it. */
export function minimumContrast(
	{ width, height, data }: Pixels,
	boxes: TextArea[],
	ink: Ink,
	opacity = 0,
) {
	const tint = ink === "light" ? 0 : 255;
	const amount = opacity / 100;
	const channel = fromSRGB.map(
		(_, value) => fromSRGB[Math.round(value + (tint - value) * amount)],
	);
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
					0.2126 * channel[data[i]] +
					0.7152 * channel[data[i + 1]] +
					0.0722 * channel[data[i + 2]];
				const ratio =
					ink === "light" ? 1.05 / (light + 0.05) : (light + 0.05) / 0.05;
				min = Math.min(min, ratio);
			}
		}
	}
	return Number.isFinite(min) ? min : null;
}

/** The lightest tint, in whole percent, that keeps every line readable in every
 * frame. More tint always means more contrast, so halve the range each time. */
export function readableOpacity(
	frames: { image: Pixels; lines: TextArea[] }[],
	ink: Ink,
	target: number,
) {
	const passes = (opacity: number) =>
		frames.every(
			({ image, lines }) =>
				(minimumContrast(image, lines, ink, opacity) ?? Infinity) >= target,
		);
	let low = 0;
	let high = 100;
	while (low < high) {
		const middle = Math.floor((low + high) / 2);
		if (passes(middle)) high = middle;
		else low = middle + 1;
	}
	return low;
}
