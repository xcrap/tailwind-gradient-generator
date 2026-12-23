import { svgDataUrl } from "./render";
import { FIELD_VERTEX, fieldFragment } from "./shader";
import type {
	FieldMode,
	GradientDocument,
	GradientField,
	ImageFormat,
} from "./types";

export interface FieldRenderer {
	readonly gl: WebGLRenderingContext;
	render(
		doc: GradientDocument,
		phase: number,
		width: number,
		height: number,
	): void;
	dispose(): void;
}
export function createFieldProgram(
	canvas: HTMLCanvasElement,
	vertexSource: string,
	fragmentSource: string,
): FieldRenderer {
	const gl = canvas.getContext("webgl", {
		alpha: false,
		antialias: false,
		preserveDrawingBuffer: true,
		powerPreference: "low-power",
	});
	if (!gl)
		throw new Error(
			"This browser cannot render live gradients. Enable graphics acceleration and reload.",
		);
	// The HTML exporter serialises this function. Method syntax avoids
	// transpilers adding external function naming helpers to its body.
	const locations = new Map<string, WebGLUniformLocation | null>();
	const { compile, loc } = {
		compile(type: number, source: string) {
			const shader = gl.createShader(type);
			if (!shader) throw new Error("Could not create the gradient shader.");
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
				const error = gl.getShaderInfoLog(shader);
				gl.deleteShader(shader);
				throw new Error(error || "Gradient shader failed.");
			}
			return shader;
		},
		loc(key: string) {
			if (!locations.has(key))
				locations.set(key, gl.getUniformLocation(program, key));
			return locations.get(key) ?? null;
		},
	};
	const vertex = compile(gl.VERTEX_SHADER, vertexSource),
		fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
	const program = gl.createProgram();
	if (!program) throw new Error("Could not initialize gradients.");
	gl.attachShader(program, vertex);
	gl.attachShader(program, fragment);
	// Programs share a canvas, so they must agree on where the corners live.
	gl.bindAttribLocation(program, 0, "position");
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS))
		throw new Error(
			gl.getProgramInfoLog(program) || "Gradient program failed.",
		);
	// biome-ignore lint/correctness/useHookAtTopLevel: WebGL useProgram is not a React hook.
	gl.useProgram(program);
	const buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
		gl.STATIC_DRAW,
	);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	return {
		gl,
		render(doc, phase, width, height) {
			const field = doc.field;
			if (!field) return;
			const w = Math.max(1, Math.round(width)),
				h = Math.max(1, Math.round(height));
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			gl.viewport(0, 0, w, h);
			// biome-ignore lint/correctness/useHookAtTopLevel: WebGL useProgram is not a React hook.
			gl.useProgram(program);
			gl.uniform2f(loc("resolution"), w, h);
			gl.uniform2f(loc("center"), field.x / 100, field.y / 100);
			// Position within its own style; the first of each needs no entry.
			gl.uniform1f(
				loc("variant"),
				(
					{
						radial: 1,
						conic: 2,
						arches: 1,
						sunburst: 2,
						dots: 1,
						stripes: 2,
						crescent: 1,
						eclipse: 2,
						arc: 3,
						threshold: 1,
						opening: 2,
					} as Record<string, number>
				)[field.variant ?? ""] ?? 0,
			);
			// Modes added with look 2 have no earlier rendering to preserve.
			gl.uniform1f(
				loc("look"),
				field.look === 2 || field.mode === "glow" || field.mode === "plane"
					? 1
					: 0,
			);
			gl.uniform1f(loc("angle"), (field.angle * Math.PI) / 180);
			for (const key of ["softness", "spread", "curve", "detail"] as const)
				gl.uniform1f(loc(key), field[key] / 100);
			gl.uniform1f(loc("seed"), field.seed);
			gl.uniform1f(loc("phase"), phase);
			gl.uniform1f(loc("grain"), doc.grain / 100);
			gl.uniform3fv(
				loc("colors[0]"),
				new Float32Array(
					field.palette.flatMap((hex) =>
						[1, 3, 5].map(
							(i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255,
						),
					),
				),
			);
			// Convert the palette to Oklab once per frame instead of once per pixel.
			gl.uniform3fv(
				loc("labs[0]"),
				new Float32Array(
					field.palette.flatMap((hex) => {
						const [r, g, b] = [1, 3, 5].map(
							(i) => (Number.parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2,
						);
						const [l, m, s] = [
							0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
							0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
							0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
						].map(Math.cbrt);
						return [
							0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
							1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
							0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
						];
					}),
				),
			);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
		},
		dispose() {
			gl.deleteBuffer(buffer);
			gl.deleteProgram(program);
			gl.deleteShader(vertex);
			gl.deleteShader(fragment);
		},
	};
}
/** Draws any style on one canvas, compiling each the first time it is used. */
export function createFieldRenderer(
	canvas: HTMLCanvasElement,
	first: FieldMode = "beam",
): FieldRenderer {
	const programs = new Map<FieldMode, FieldRenderer>();
	const program = (mode: FieldMode) => {
		let ready = programs.get(mode);
		if (!ready) {
			ready = createFieldProgram(canvas, FIELD_VERTEX, fieldFragment(mode));
			programs.set(mode, ready);
		}
		return ready;
	};
	const { gl } = program(first);
	return {
		gl,
		render(doc, phase, width, height) {
			if (doc.field) program(doc.field.mode).render(doc, phase, width, height);
		},
		dispose() {
			for (const ready of programs.values()) ready.dispose();
			programs.clear();
		},
	};
}
type Snapshot = { canvas: HTMLCanvasElement; renderer: FieldRenderer };
let snapshot: Snapshot | undefined;
const previews = new Map<string, string>();

function checkCapture({ renderer: { gl }, canvas }: Snapshot) {
	if (
		gl.isContextLost() ||
		gl.getError() !== gl.NO_ERROR ||
		gl.drawingBufferWidth !== canvas.width ||
		gl.drawingBufferHeight !== canvas.height
	)
		throw new Error(
			"Graphics capture failed. Try again or choose a smaller size.",
		);
}

function captureFrame(
	doc: GradientDocument,
	phase: number,
	width: number,
	height: number,
) {
	if (!snapshot) {
		const canvas = document.createElement("canvas");
		const renderer = createFieldRenderer(canvas, doc.field?.mode);
		snapshot = { canvas, renderer };
	}
	if (snapshot.renderer.gl.isContextLost())
		throw new Error("The graphics connection was lost. Try again.");
	snapshot.renderer.render(doc, phase, width, height);
	checkCapture(snapshot);
	return snapshot;
}

function discardSnapshot(failed: Snapshot | undefined) {
	// Encoding a PNG can finish after a different capture replaced its canvas.
	if (failed && failed === snapshot) {
		snapshot = undefined;
		failed.renderer.dispose();
	}
}

function frameHeight(doc: GradientDocument, width: number) {
	const [x, y] = doc.aspectRatio.split(":").map(Number);
	return Math.round((width * y) / x);
}

function capture<T>(
	doc: GradientDocument,
	phase: number,
	width: number,
	height: number,
	read: (canvas: HTMLCanvasElement) => T,
): T {
	for (let attempt = 0; ; attempt++) {
		try {
			const frame = captureFrame(doc, phase, width, height);
			const result = read(frame.canvas);
			checkCapture(frame);
			return result;
		} catch (error) {
			discardSnapshot(snapshot);
			if (attempt) throw error;
		}
	}
}

export function drawSnapshot(
	doc: GradientDocument,
	phase: number,
	width: number,
	height: number,
	target: CanvasRenderingContext2D,
) {
	capture(doc, phase, width, height, (canvas) =>
		target.drawImage(canvas, 0, 0),
	);
}

let encodesWebp: boolean | undefined;
/** Some browsers read WebP but silently encode a PNG in its place. */
export function canEncodeWebp(): boolean {
	if (typeof document === "undefined") return false;
	encodesWebp ??= document
		.createElement("canvas")
		.toDataURL("image/webp")
		.startsWith("data:image/webp");
	return encodesWebp;
}

/** Grain up to about 25 is a dither of one or two levels, and 0.9 is the lowest
 * quality that leaves no visible blocks in dark areas. Visible grain needs
 * 0.95, or the encoder smooths most of it away. */
export function webpQuality(grain: number) {
	return grain < 25 ? 0.9 : 0.95;
}

export function fieldDataUrl(
	doc: GradientDocument,
	width = 480,
	phase = doc.field?.phase ?? 0,
	format: ImageFormat = "png",
): string {
	const key =
		width <= 480
			? JSON.stringify([
					doc.field,
					doc.grain,
					doc.aspectRatio,
					width,
					phase,
					format,
				])
			: undefined;
	if (key && previews.has(key)) return previews.get(key) as string;
	const data = capture(doc, phase, width, frameHeight(doc, width), (canvas) => {
		const url = canvas.toDataURL(`image/${format}`, webpQuality(doc.grain));
		if (!url.startsWith(`data:image/${format};base64,`))
			throw new Error("The image could not be captured. Try a smaller size.");
		return url;
	});
	if (key) {
		if (previews.size >= 80)
			previews.delete(previews.keys().next().value as string);
		previews.set(key, data);
	}
	return data;
}
export function fieldDefaults(
	mode: GradientField["mode"] = "beam",
): GradientField {
	return {
		look: 2,
		mode,
		palette: ["#070b17", "#101f40", "#244489", "#487dc9", "#9cc8ef", "#f1f8fb"],
		angle: 22,
		x: 50,
		y: 46,
		softness: 62,
		spread: 42,
		curve: 35,
		detail: 35,
		speed: 22,
		seed: 21,
		phase: 0,
	};
}

/** A plain gradient from the same palette, for when there is no graphics card. */
export function fallbackGradient(field: GradientField): string {
	const { mode, palette } = field;
	const origin = `circle at ${field.x}% ${field.y}%`;
	if (mode === "glow")
		return `radial-gradient(${origin}, ${[...palette].reverse().join(", ")})`;
	if (mode === "plane")
		return `linear-gradient(${field.angle + 90}deg, ${palette.join(", ")})`;
	return mode === "mesh" || mode === "halo"
		? `radial-gradient(${origin}, ${palette.join(", ")})`
		: `linear-gradient(${field.angle + 180}deg, ${palette.join(", ")})`;
}

// Read-only visual previews use the same GPU program as the live artwork.
export function previewDataUrl(doc: GradientDocument, width = 240): string {
	if (doc.field) return fieldDataUrl(doc, width);
	return svgDataUrl(doc);
}

export async function fieldImageBlob(
	doc: GradientDocument,
	width: number,
	format: ImageFormat = "png",
): Promise<Blob> {
	for (let attempt = 0; ; attempt++) {
		let frame: Snapshot | undefined;
		try {
			frame = captureFrame(
				doc,
				doc.field?.phase ?? 0,
				width,
				frameHeight(doc, width),
			);
			const { canvas } = frame;
			const blob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob(resolve, `image/${format}`, webpQuality(doc.grain)),
			);
			checkCapture(frame);
			if (!blob?.size)
				throw new Error("Could not create this image. Try a smaller size.");
			if (format === "webp" && blob.type !== "image/webp")
				throw new Error("This browser cannot save WebP. Choose PNG instead.");
			return blob;
		} catch (error) {
			discardSnapshot(frame ?? snapshot);
			if (attempt) throw error;
		}
	}
}
