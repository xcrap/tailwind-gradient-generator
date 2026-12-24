import { createFieldRenderer, type FieldRenderer } from "./field";
import { type VideoSample, type VideoTrack, writeMp4 } from "./mp4";
import { loopPhase } from "./runtime";
import type { GradientDocument } from "./types";

export const LOOP_SECONDS = [6, 10, 20] as const;
export const LOOP_FPS = 30;

/** `change` is how far the ends of a loop differ from its middle, averaged over
 * every pixel in 8-bit levels. `pace` limits the phase travelled per second:
 * beyond it, folds swing back and forth within one loop and look restless. */
export const MOVEMENTS = {
	gentle: { change: 3, pace: 0.25 },
	flowing: { change: 7, pace: 0.5 },
	lively: { change: 14, pace: 0.9 },
};
export type Movement = keyof typeof MOVEMENTS;

/**
 * Live motion drifts over minutes, so a few seconds of it look still, and each
 * style moves at its own rate. Measure this artwork and find how far it has to
 * travel for the movement to show.
 */
export function measureReach(
	doc: GradientDocument,
	movement: Movement,
	seconds: number,
	renderer: FieldRenderer,
) {
	const width = 96;
	const height = 60;
	const { gl } = renderer;
	const look = (phase: number) => {
		const pixels = new Uint8Array(width * height * 4);
		renderer.render({ ...doc, grain: 0 }, phase, width, height);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		return pixels;
	};
	const { phase } = doc.field;
	const start = look(phase);
	const change = (reach: number) =>
		Math.max(
			...[reach, -reach].map((offset) => {
				const pixels = look(phase + offset);
				let sum = 0;
				for (let i = 0; i < pixels.length; i++)
					sum += Math.abs(pixels[i] - start[i]);
				return sum / (width * height * 3);
			}),
		);
	const target = MOVEMENTS[movement];
	const limit = target.pace * seconds;
	for (let reach = 0.05; reach < limit; reach *= 1.2)
		if (change(reach) >= target.change) return reach;
	return limit;
}
// High profile first, then what older hardware accepts. Level 5.1 covers 2560 px.
// 0 is lossless, 51 is worst. Low enough to keep film grain.
const QUANTIZER = 14;
const CODECS = ["avc1.640033", "avc1.4d0033", "avc1.420033"];

export const canEncodeVideo = () =>
	typeof VideoEncoder === "function" && typeof VideoFrame === "function";

/** `long` is the longer side. H.264 needs an even width and height. */
export function videoSize(doc: GradientDocument, long: number) {
	const [w, h] = doc.aspectRatio.split(":").map(Number);
	const scale = long / Math.max(w, h);
	const even = (value: number) => Math.round((value * scale) / 2) * 2;
	return { width: even(w), height: even(h) };
}

interface LoopOptions {
	width: number;
	height: number;
	seconds: number;
	movement: Movement;
	signal?: AbortSignal;
	onProgress?: (done: number) => void;
}

/** Encodes every frame of a loop once, at an exact time, instead of recording
 * the screen. A slow computer takes longer but never drops a frame. */
export async function encodeLoop(
	doc: GradientDocument,
	{ width, height, seconds, movement, signal, onProgress }: LoopOptions,
): Promise<Blob> {
	const field = doc.field;
	if (!field || !canEncodeVideo())
		throw new Error("This browser cannot make videos. Try Chrome or Safari.");
	const settings = {
		width,
		height,
		framerate: LOOP_FPS,
		avc: { format: "avc" as const },
	};
	// Every frame at the same quality is ideal: the last one then matches the
	// first, grain included. Some browsers only offer a target bitrate.
	const modes = [
		{ bitrateMode: "quantizer" as const },
		{ bitrate: Math.round(width * height * LOOP_FPS * 0.6) },
	];
	let config: VideoEncoderConfig | undefined;
	for (const mode of modes) {
		for (const codec of CODECS) {
			const candidate = { ...settings, ...mode, codec };
			const support = await VideoEncoder.isConfigSupported(candidate).catch(
				() => null,
			);
			if (!config && support?.supported) config = candidate;
		}
	}
	if (!config)
		throw new Error(
			"This browser cannot make MP4 video at this size. Try a smaller one.",
		);

	const steady = config.bitrateMode === "quantizer";
	// With a bitrate, the opening frames come out blocky until the encoder finds
	// its level. Let it settle on the end of the loop, then leave that part out.
	const lead = steady ? 0 : LOOP_FPS;

	const samples: VideoSample[] = [];
	let description: Uint8Array | undefined;
	let color: VideoTrack["color"];
	let failure: Error | undefined;
	const encoder = new VideoEncoder({
		output(chunk, metadata) {
			const source = metadata?.decoderConfig;
			if (source?.description) {
				const bytes = source.description;
				description = ArrayBuffer.isView(bytes)
					? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
					: new Uint8Array(bytes);
				description = description.slice();
				color = source.colorSpace as VideoTrack["color"];
			}
			const index = Math.round((chunk.timestamp * LOOP_FPS) / 1e6) - lead;
			if (index < 0) return;
			const data = new Uint8Array(chunk.byteLength);
			chunk.copyTo(data);
			samples.push({
				data,
				key: chunk.type === "key",
				index,
			});
		},
		error(error) {
			failure = error;
		},
	});
	const canvas = document.createElement("canvas");
	const renderer = createFieldRenderer(canvas, field.mode);
	const check = () => {
		signal?.throwIfAborted();
		if (failure) throw failure;
		if (renderer.gl.isContextLost())
			throw new Error("The graphics connection was lost. Try again.");
	};
	try {
		encoder.configure(config);
		const total = seconds * LOOP_FPS;
		const reach = measureReach(doc, movement, seconds, renderer);
		for (let i = -lead; i < total; i++) {
			check();
			renderer.render(
				doc,
				loopPhase(field.phase, reach, i / total),
				width,
				height,
			);
			const frame = new VideoFrame(canvas, {
				timestamp: Math.round(((i + lead) * 1e6) / LOOP_FPS),
				duration: Math.round(1e6 / LOOP_FPS),
			});
			encoder.encode(frame, {
				keyFrame: i === 0 || i === -lead,
				...(steady && { avc: { quantizer: QUANTIZER } }),
			});
			frame.close();
			onProgress?.((i + lead + 1) / (total + lead));
			// Let the page breathe, and never queue more than a few frames.
			do {
				await new Promise((resolve) => setTimeout(resolve));
				check();
			} while (encoder.encodeQueueSize > 3);
		}
		await encoder.flush();
		check();
	} finally {
		if (encoder.state !== "closed") encoder.close();
		renderer.dispose();
	}
	if (!description || samples.length !== seconds * LOOP_FPS)
		throw new Error("The video could not be finished. Try again.");
	return new Blob(
		[writeMp4({ width, height, fps: LOOP_FPS, description, samples, color })],
		{ type: "video/mp4" },
	);
}
