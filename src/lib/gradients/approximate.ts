/** Fits a few stacked CSS gradients to a rendered frame. The result is an
 * approximation: it has no grain, and tight folds and tilted rings soften.
 *
 * CSS blends hex stops linearly in premultiplied sRGB, so for a fixed shape the
 * best stop colours are a small least squares problem. Only the shape (an
 * angle, or a centre and proportion) has to be searched. */

export interface FrameSample {
	/** RGBA bytes, row by row. */
	data: ArrayLike<number>;
	width: number;
	height: number;
}
/** One number is a linear angle in degrees. Three are a radial centre as
 * fractions of the box and the log of its horizontal to vertical proportion. */
type Shape = [angle: number] | [x: number, y: number, stretch: number];
interface Layer {
	shape: Shape;
	/** Alpha, then premultiplied red, green and blue, from 0 to 1. */
	stops: Float64Array;
}
interface Fit extends Layer {
	error: number;
}
export interface GradientApproximation {
	backgroundImage: string;
	/** Mean difference per channel from the sampled frame, from 0 to 255. */
	meanError: number;
}

const mean = (values: Float64Array) =>
	values.reduce((sum, v) => sum + v, 0) / values.length;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const round = (v: number, digits: number) => Number(v.toFixed(digits));

// Radial stops run from the closest to the farthest point of the box, so none
// are spent outside the visible part of a distant centre.
function radialSpan([cx, cy, stretch]: [number, number, number]) {
	const k = Math.exp(stretch);
	const far = Math.hypot(
		Math.max(Math.abs(cx), Math.abs(1 - cx)),
		k * Math.max(Math.abs(cy), Math.abs(1 - cy)),
	);
	const near = Math.hypot(cx - clamp(cx), k * (cy - clamp(cy)));
	return { k, near, far };
}

function createFitter(sample: FrameSample, aspect: number, stopCount: number) {
	const { data, width, height } = sample;
	const pixels = width * height;
	const size = stopCount * 4;
	const target = new Float64Array(pixels * 3);
	for (let i = 0; i < pixels; i++)
		for (let c = 0; c < 3; c++) target[i * 3 + c] = data[i * 4 + c] / 255;

	/** Position of every pixel along the stops, from 0 to stopCount - 1. */
	const along = new Float64Array(pixels);
	function locate(shape: Shape) {
		const last = stopCount - 1;
		let i = 0;
		if (shape.length === 1) {
			const angle = (shape[0] * Math.PI) / 180;
			const dx = Math.sin(angle) * aspect;
			const dy = -Math.cos(angle);
			const length = Math.abs(dx) + Math.abs(dy);
			for (let row = 0; row < height; row++) {
				const y = ((row + 0.5) / height - 0.5) * dy;
				for (let column = 0; column < width; column++) {
					const x = ((column + 0.5) / width - 0.5) * dx;
					along[i++] = clamp(0.5 + (x + y) / length) * last;
				}
			}
			return;
		}
		const { k, near, far } = radialSpan(shape);
		for (let row = 0; row < height; row++) {
			const y = k * ((row + 0.5) / height - shape[1]);
			for (let column = 0; column < width; column++) {
				const x = (column + 0.5) / width - shape[0];
				along[i++] =
					clamp((Math.sqrt(x * x + y * y) - near) / (far - near)) * last;
			}
		}
	}

	/** Paint a layer over premultiplied alpha, red, green and blue. */
	function paint(under: Float64Array, { shape, stops }: Layer) {
		locate(shape);
		const out = new Float64Array(pixels * 4);
		for (let i = 0; i < pixels; i++) {
			const slot = Math.min(stopCount - 2, Math.floor(along[i]));
			const f = along[i] - slot;
			const at = slot * 4;
			const alpha = stops[at] * (1 - f) + stops[at + 4] * f;
			for (let c = 0; c < 4; c++)
				out[i * 4 + c] =
					stops[at + c] * (1 - f) +
					stops[at + 4 + c] * f +
					(1 - alpha) * under[i * 4 + c];
		}
		return out;
	}

	/** Returns a solver for the best stops of any shape, given what is painted
	 * under and over the layer. */
	function between(under: Float64Array, over: Float64Array, opaque: boolean) {
		// Every product that does not depend on the shape, five for the matrix
		// and four for the right hand side of each pixel.
		const terms = new Float64Array(pixels * 9);
		let constant = 0;
		for (let i = 0; i < pixels; i++) {
			const show = 1 - over[i * 4];
			const at = i * 9;
			terms[at] = show * show;
			for (let c = 1; c < 4; c++) {
				const below = opaque ? 0 : under[i * 4 + c];
				const want = target[i * 3 + c - 1] - over[i * 4 + c] - show * below;
				constant += want * want;
				terms[at + c] = -show * show * below;
				terms[at + 4] += show * show * below * below;
				terms[at + 5] -= show * below * want;
				terms[at + 5 + c] = show * want;
			}
		}
		const bands = new Float64Array(stopCount * 10);
		const normal = new Float64Array(size * size);

		return (shape: Shape): Fit => {
			locate(shape);
			const rhs = new Float64Array(size);
			bands.fill(0);
			normal.fill(0);
			for (let i = 0; i < pixels; i++) {
				const slot = Math.min(stopCount - 2, Math.floor(along[i]));
				const f = along[i] - slot;
				const g = 1 - f;
				const gg = g * g;
				const gf = g * f;
				const ff = f * f;
				const from = i * 9;
				const band = slot * 10;
				for (let t = 0; t < 5; t++) {
					const term = terms[from + t];
					bands[band + t] += gg * term;
					bands[band + 5 + t] += gf * term;
					bands[band + 10 + t] += ff * term;
				}
				for (let c = 0; c < 4; c++) {
					const term = terms[from + 5 + c];
					rhs[slot * 4 + c] += g * term;
					rhs[slot * 4 + 4 + c] += f * term;
				}
			}
			// Each stop only overlaps itself and its neighbours.
			const block = (row: number, column: number, band: number) => {
				normal[row * size + column] = bands[band + 4];
				for (let c = 1; c < 4; c++) {
					normal[(row + c) * size + column + c] = bands[band];
					normal[row * size + column + c] = bands[band + c];
					normal[(row + c) * size + column] = bands[band + c];
				}
			};
			for (let k = 0; k < stopCount; k++) {
				block(k * 4, k * 4, k * 10);
				if (k === stopCount - 1) continue;
				block(k * 4, k * 4 + 4, k * 10 + 5);
				block(k * 4 + 4, k * 4, k * 10 + 5);
			}
			for (let i = 0; i < size; i++) normal[i * size + i] += pixels * 1e-6;
			const stops = solveSymmetric(normal, rhs, size);
			constrain(stops, normal, rhs, opaque);
			let error = constant;
			for (let i = 0; i < size; i++) {
				let sum = -2 * rhs[i];
				for (let j = 0; j < size; j++) sum += normal[i * size + j] * stops[j];
				error += stops[i] * sum;
			}
			return { shape, stops, error };
		};
	}

	// Colours must be displayable, so finish with a projected Gauss-Seidel solve
	// that keeps every premultiplied channel between zero and its alpha.
	function constrain(
		x: Float64Array,
		normal: Float64Array,
		rhs: Float64Array,
		opaque: boolean,
	) {
		for (let k = 0; k < size; k += 4) {
			x[k] = opaque ? 1 : clamp(x[k]);
			for (let c = 1; c < 4; c++) x[k + c] = clamp(x[k + c], 0, x[k]);
		}
		for (let sweep = 0; sweep < 8; sweep++)
			for (let i = 0; i < size; i++) {
				const stop = i - (i % 4);
				if (i === stop && opaque) continue;
				let sum = rhs[i];
				const end = Math.min(size, stop + 8);
				for (let j = Math.max(0, stop - 4); j < end; j++)
					if (j !== i) sum -= normal[i * size + j] * x[j];
				const best = sum / normal[i * size + i];
				x[i] =
					i === stop
						? clamp(best, Math.max(x[i + 1], x[i + 2], x[i + 3]), 1)
						: clamp(best, 0, x[stop]);
			}
	}

	/** Difference of every channel from the frame, from 0 to 255. */
	function errors(painted: Float64Array) {
		return target.map(
			(want, i) =>
				Math.abs(painted[Math.floor(i / 3) * 4 + 1 + (i % 3)] - want) * 255,
		);
	}

	return { pixels, paint, between, errors };
}

/** Gaussian elimination. The matrix is symmetric positive definite, so it
 * needs no pivoting, and stops only touch their neighbours. */
function solveSymmetric(matrix: Float64Array, rhs: Float64Array, n: number) {
	const m = matrix.slice();
	const x = rhs.slice();
	for (let i = 0; i < n; i++) {
		const end = Math.min(n, i + 8);
		for (let j = i + 1; j < end; j++) {
			const f = m[j * n + i] / m[i * n + i];
			for (let k = i; k < end; k++) m[j * n + k] -= f * m[i * n + k];
			x[j] -= f * x[i];
		}
	}
	for (let i = n - 1; i >= 0; i--) {
		const end = Math.min(n, i + 8);
		for (let k = i + 1; k < end; k++) x[i] -= m[i * n + k] * x[k];
		x[i] /= m[i * n + i];
	}
	return x;
}

const START_SHAPES: Shape[] = [];
for (let angle = 0; angle < 180; angle += 15) START_SHAPES.push([angle]);
for (const x of [-1, -0.2, 0.2, 0.5, 0.8, 1.2, 2])
	for (const y of [-1, -0.2, 0.2, 0.5, 0.8, 1.2, 2])
		for (const stretch of [-0.7, 0, 0.7]) START_SHAPES.push([x, y, stretch]);

/** Move one parameter at a time, halving the step when nothing improves. */
function refine(
	start: Fit,
	solve: (shape: Shape) => Fit,
	scale: number,
	rounds: number,
) {
	let best = start;
	let step = scale;
	for (let round = 0; round < rounds; round++) {
		const before = best;
		for (let i = 0; i < best.shape.length; i++)
			for (const sign of [-1, 1]) {
				const shape = best.shape.slice() as Shape;
				const unit =
					shape.length === 1
						? 30
						: i < 2
							? 0.5 + Math.abs((shape[i] as number) - 0.5)
							: 1;
				shape[i] = (shape[i] as number) + sign * step * unit;
				if (shape.length === 3) {
					shape[0] = clamp(shape[0], -6, 7);
					shape[1] = clamp(shape[1], -6, 7);
					shape[2] = clamp(shape[2], -2.5, 2.5);
				}
				const next = solve(shape);
				if (next.error < best.error) best = next;
			}
		if (best === before) step /= 2;
	}
	return best;
}

function hex(stops: Float64Array, at: number) {
	const alpha = Math.round(stops[at] * 255);
	if (!alpha) return "#0000";
	const bytes = [1, 2, 3].map((c) =>
		Math.round(clamp(stops[at + c] / stops[at]) * 255),
	);
	if (alpha < 255) bytes.push(alpha);
	return `#${bytes.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function layerCss({ shape, stops }: Layer) {
	const count = stops.length / 4;
	let direction: string;
	let place: (fraction: number) => number;
	if (shape.length === 1) {
		direction = `linear-gradient(${round(shape[0], 1)}deg`;
		place = (f) => f;
	} else {
		const { k, near, far } = radialSpan(shape);
		const percent = (v: number) => `${round(v * 100, 1)}%`;
		direction = `radial-gradient(${percent(far)} ${percent(far / k)} at ${percent(shape[0])} ${percent(shape[1])}`;
		place = (f) => (near + f * (far - near)) / far;
	}
	const list = Array.from({ length: count }, (_, i) => {
		const at = round(place(i / (count - 1)) * 100, 1);
		// The first and last stops need no position at the ends of the line.
		const position =
			(i === 0 && at === 0) || (i === count - 1 && at === 100) ? "" : ` ${at}%`;
		return hex(stops, i * 4) + position;
	});
	return `${direction}, ${list.join(", ")})`;
}

/** Even dimensions for a sample of roughly 1500 pixels, enough for shapes that
 * eight stops can describe. */
export function sampleSize(aspect: number) {
	return {
		width: 2 * Math.round(Math.sqrt(375 * aspect)),
		height: 2 * Math.round(Math.sqrt(375 / aspect)),
	};
}

/** Average blocks of pixels, for a quicker search. */
function shrink({ data, width, height }: FrameSample, by: number): FrameSample {
	const w = Math.max(2, Math.floor(width / by));
	const h = Math.max(2, Math.floor(height / by));
	const out = new Float64Array(w * h * 4);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++)
			for (let c = 0; c < 4; c++) {
				let sum = 0;
				for (let dy = 0; dy < by; dy++)
					for (let dx = 0; dx < by; dx++)
						sum += data[((y * by + dy) * width + x * by + dx) * 4 + c];
				out[(y * w + x) * 4 + c] = sum / (by * by);
			}
	return { data: out, width: w, height: h };
}

const STOPS = 8;
const MAX_LAYERS = 4;

export function approximateFrame(
	sample: FrameSample,
	aspect: number,
): GradientApproximation {
	const search = createFitter(shrink(sample, 2), aspect, STOPS);
	let layers: Layer[] = [];
	const stack = (fitter: typeof search, list: Layer[]) =>
		list.reduce(fitter.paint, new Float64Array(fitter.pixels * 4));
	const solver = (fitter: typeof search, n: number) =>
		fitter.between(
			stack(fitter, layers.slice(0, n)),
			stack(fitter, layers.slice(n + 1)),
			n === 0,
		);

	// Add layers from the back, each fitted to what is still missing, then
	// revisit them all because later layers change what the earlier ones owe.
	// Stop when another layer would add more code than likeness.
	let error = Number.POSITIVE_INFINITY;
	while (layers.length < MAX_LAYERS) {
		const previous = layers.slice();
		const solve = solver(search, layers.length);
		const starts = START_SHAPES.map(solve).sort((a, b) => a.error - b.error);
		const tuned = starts
			.slice(0, 3)
			.map((start) => refine(start, solve, 0.25, 8))
			.sort((a, b) => a.error - b.error);
		layers.push(tuned[0]);
		for (let pass = 0; pass < 2 && layers.length > 1; pass++)
			for (let n = 0; n < layers.length; n++) {
				const again = solver(search, n);
				layers[n] = refine(again(layers[n].shape), again, 0.1, 5);
			}
		const next = mean(search.errors(stack(search, layers)));
		if (next > error * 0.95) {
			layers = previous;
			break;
		}
		error = next;
		if (error < 1) break;
	}

	const full = createFitter(sample, aspect, STOPS);
	for (let pass = 0; pass < 2; pass++)
		for (let n = 0; n < layers.length; n++)
			layers[n] = solver(full, n)(layers[n].shape);
	return {
		// CSS lists the front layer first.
		backgroundImage: layers.map(layerCss).reverse().join(",\n    "),
		meanError: mean(full.errors(stack(full, layers))),
	};
}
