/** Writes H.264 frames into a small MP4 with its index first, so the video can
 * start before it has finished loading. One silent track, constant frame rate. */

export interface VideoSample {
	data: Uint8Array;
	key: boolean;
	/** Position in display order, counted in frames. */
	index: number;
}

export interface VideoTrack {
	width: number;
	height: number;
	fps: number;
	/** The avcC record from the encoder. */
	description: Uint8Array;
	samples: VideoSample[];
	color?: Partial<
		Record<"primaries" | "transfer" | "matrix", string> & { fullRange: boolean }
	>;
}

type Part = Uint8Array | number[] | string;

const u16 = (value: number) => [(value >>> 8) & 255, value & 255];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 65535)];

function join(parts: Part[]) {
	const chunks = parts.map((part) =>
		typeof part === "string"
			? Uint8Array.from(part, (letter) => letter.charCodeAt(0))
			: part instanceof Uint8Array
				? part
				: Uint8Array.from(part),
	);
	const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
	let at = 0;
	for (const chunk of chunks) {
		out.set(chunk, at);
		at += chunk.length;
	}
	return out;
}
function box(type: string, ...parts: Part[]) {
	const body = join(parts);
	return join([u32(body.length + 8), type, body]);
}
const full = (type: string, flags: number, ...parts: Part[]) =>
	box(type, u32(flags), ...parts);
const zeros = (count: number) => new Array<number>(count).fill(0);
const MATRIX = [
	...u32(65536),
	...zeros(12),
	...u32(65536),
	...zeros(12),
	...u32(0x40000000),
];

// Code points from ISO/IEC 23091-2, by their WebCodecs names.
const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFER = { bt709: 1, smpte170m: 6, "iec61966-2-1": 13 };
const MATRICES = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

function colorBox(color: VideoTrack["color"]) {
	const primaries = PRIMARIES[color?.primaries as keyof typeof PRIMARIES];
	const transfer = TRANSFER[color?.transfer as keyof typeof TRANSFER];
	const matrix = MATRICES[color?.matrix as keyof typeof MATRICES];
	if (!primaries || !transfer || matrix === undefined) return [];
	return [
		box("colr", "nclx", u16(primaries), u16(transfer), u16(matrix), [
			color?.fullRange ? 128 : 0,
		]),
	];
}

export function writeMp4(track: VideoTrack): Uint8Array<ArrayBuffer> {
	const { width, height, fps, samples } = track;
	const count = samples.length;
	const keys = samples.flatMap((sample, i) => (sample.key ? [i + 1] : []));
	// Encoders may store frames out of display order.
	const shifts = samples.map((sample, i) => sample.index - i);
	const early = Math.min(...shifts);
	const reordered = shifts.some((shift) => shift !== 0);
	const entry = box(
		"avc1",
		zeros(6),
		u16(1),
		zeros(16),
		u16(width),
		u16(height),
		u32(0x480000),
		u32(0x480000),
		u32(0),
		u16(1),
		zeros(32),
		u16(24),
		[255, 255],
		box("avcC", track.description),
		...colorBox(track.color),
	);
	const index = (offset: number) => {
		const table = box(
			"stbl",
			full("stsd", 0, u32(1), entry),
			full("stts", 0, u32(1), u32(count), u32(1)),
			...(reordered
				? [
						full(
							"ctts",
							0,
							u32(count),
							shifts.flatMap((shift) => [...u32(1), ...u32(shift - early)]),
						),
					]
				: []),
			full("stss", 0, u32(keys.length), keys.flatMap(u32)),
			full("stsc", 0, u32(1), u32(1), u32(count), u32(1)),
			full(
				"stsz",
				0,
				u32(0),
				u32(count),
				samples.flatMap((sample) => u32(sample.data.length)),
			),
			full("stco", 0, u32(1), u32(offset)),
		);
		const media = box(
			"mdia",
			full("mdhd", 0, zeros(8), u32(fps), u32(count), u16(0x55c4), u16(0)),
			full("hdlr", 0, u32(0), "vide", zeros(12), "Gradient\0"),
			box(
				"minf",
				full("vmhd", 1, zeros(8)),
				box("dinf", full("dref", 0, u32(1), full("url ", 1))),
				table,
			),
		);
		return box(
			"moov",
			full(
				"mvhd",
				0,
				zeros(8),
				u32(fps),
				u32(count),
				u32(65536),
				u16(256),
				zeros(10),
				MATRIX,
				zeros(24),
				u32(2),
			),
			box(
				"trak",
				full(
					"tkhd",
					3,
					zeros(8),
					u32(1),
					u32(0),
					u32(count),
					zeros(16),
					MATRIX,
					u32(width * 65536),
					u32(height * 65536),
				),
				// Reordered frames start late. Skip the gap, or every loop would pause.
				...(reordered
					? [
							box(
								"edts",
								full(
									"elst",
									0,
									u32(1),
									u32(count),
									u32(-early),
									u16(1),
									u16(0),
								),
							),
						]
					: []),
				media,
			),
		);
	};
	const type = box("ftyp", "isom", u32(512), "isomiso2avc1mp41");
	// The index has the same length whatever offset it points to.
	const offset = type.length + index(0).length + 8;
	return join([
		type,
		index(offset),
		box("mdat", ...samples.map((sample) => sample.data)),
	]);
}
