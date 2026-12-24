import assert from "node:assert/strict";
import { test } from "node:test";
import { approximateFrame, sampleSize } from "../src/lib/gradients/approximate";
import { ASPECT_RATIOS } from "../src/lib/gradients/index";

type Pixel = [red: number, green: number, blue: number, alpha: number];

function parseHex(hex: string): Pixel {
	const digits =
		hex.length < 6 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
	const bytes = (digits.match(/../g) ?? []).map((v) => Number.parseInt(v, 16));
	const [r, g, b, a = 255] = bytes;
	return [r, g, b, a / 255];
}

/** An independent reading of the generated code, following the CSS rules for
 * gradient lines and premultiplied interpolation. */
function rasterise(css: string, width: number, height: number, aspect: number) {
	const layers = css.split(/,\n\s*/).reverse();
	const out: number[] = [];
	for (let i = 0; i < width * height; i++) {
		const x = ((i % width) + 0.5) / width;
		const y = (Math.floor(i / width) + 0.5) / height;
		let pixel = [0, 0, 0];
		for (const layer of layers) {
			const inner = layer.slice(layer.indexOf("(") + 1, -1).split(", ");
			const line = inner[0].match(/-?[\d.]+/g)?.map(Number) ?? [];
			let t: number;
			if (layer.startsWith("linear")) {
				const angle = (line[0] * Math.PI) / 180;
				const dx = Math.sin(angle) * aspect;
				const dy = -Math.cos(angle);
				t =
					0.5 +
					((x - 0.5) * dx + (y - 0.5) * dy) / (Math.abs(dx) + Math.abs(dy));
			} else {
				const [rx, ry, cx, cy] = line.map((v) => v / 100);
				t = Math.hypot((x - cx) / rx, (y - cy) / ry);
			}
			const stops = inner.slice(1).map((stop, n) => {
				const [color, at = n ? "100%" : "0%"] = stop.split(" ");
				return { color: parseHex(color), at: Number.parseFloat(at) / 100 };
			});
			const next = stops.findIndex((stop) => stop.at >= t);
			const b = stops[next === -1 ? stops.length - 1 : next];
			const a = stops[next === -1 ? stops.length - 1 : Math.max(0, next - 1)];
			const f = b.at > a.at ? (t - a.at) / (b.at - a.at) : 0;
			const alpha = a.color[3] * (1 - f) + b.color[3] * f;
			pixel = pixel.map(
				(under, c) =>
					a.color[c] * a.color[3] * (1 - f) +
					b.color[c] * b.color[3] * f +
					under * (1 - alpha),
			);
		}
		out.push(...pixel, 255);
	}
	return out;
}

const difference = (a: ArrayLike<number>, b: ArrayLike<number>) => {
	let sum = 0;
	for (let i = 0; i < a.length; i++)
		if (i % 4 < 3) sum += Math.abs(a[i] - b[i]);
	return sum / (a.length * 0.75);
};

test("samples keep the frame's proportions and split into even blocks", () => {
	for (const ratio of ASPECT_RATIOS) {
		const [w, h] = ratio.split(":").map(Number);
		const { width, height } = sampleSize(w / h);
		assert.equal((width % 2) + (height % 2), 0);
		assert.ok(Math.abs(width / height / (w / h) - 1) < 0.06, ratio);
		assert.ok(width * height > 1200 && width * height < 1700, ratio);
	}
});

test("a single CSS gradient is recovered with a single layer", () => {
	const source = "linear-gradient(115deg, #0b1d3a, #f2b880)";
	const data = rasterise(source, 48, 30, 1.6);
	const result = approximateFrame({ data, width: 48, height: 30 }, 1.6);
	assert.ok(result.meanError < 0.5, `${result.meanError}`);
	assert.equal(result.backgroundImage.split("-gradient(").length - 1, 1);
});

test("the reported error matches an independent rendering of the code", () => {
	for (const ratio of ["16:10", "9:16"]) {
		const [w, h] = ratio.split(":").map(Number);
		const { width, height } = sampleSize(w / h);
		// A curved sheet with a warm glow, unlike any single CSS gradient.
		const data = Array.from({ length: width * height }, (_, i) => {
			const x = (i % width) / width;
			const y = Math.floor(i / width) / height;
			const sheet = 1 / (1 + Math.exp(-9 * (y - 0.45 - 0.2 * Math.sin(x * 3))));
			const glow = Math.exp(-9 * ((x - 0.3) ** 2 + (y - 0.9) ** 2));
			return [20 + 180 * glow, 30 + 120 * sheet, 60 + 170 * sheet, 255];
		}).flat();
		const result = approximateFrame({ data, width, height }, w / h);
		const drawn = rasterise(result.backgroundImage, width, height, w / h);
		const measured = difference(drawn, data);
		assert.ok(result.meanError < 5, `${ratio}: ${result.meanError}`);
		assert.ok(
			Math.abs(measured - result.meanError) < 0.4,
			`${ratio}: reported ${result.meanError}, drew ${measured}`,
		);
		assert.doesNotMatch(result.backgroundImage, /NaN|Infinity|undefined/);
		assert.ok(result.backgroundImage.length < 800);
	}
});
