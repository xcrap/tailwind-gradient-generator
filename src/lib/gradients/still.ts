import type { GradientDocument } from "./types";

const percent = (fraction: number) => `${Number((fraction * 100).toFixed(4))}%`;
const smoothstep = (x: number) => x * x * (3 - 2 * x);

// Invert the shader's diffusion curve so all six palette colours land on
// exact stops. With no diffusion the first and last colours have flat tails.
function position(value: number, softness: number) {
	if (softness === 1) return value;
	if (value === 0) return softness === 0 ? 0.2 : 0;
	if (value === 1) return softness === 0 ? 0.8 : 1;
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 22; i++) {
		const t = (lo + hi) / 2;
		const curve = smoothstep(Math.min(1, Math.max(0, (t - 0.2) / 0.6)));
		if (curve * (1 - softness) + t * softness < value) lo = t;
		else hi = t;
	}
	return (lo + hi) / 2;
}

/** Editable approximation of the Still shader. Preserve palette variables in
 * every interpolated stop so changing one colour updates its entire ramp. */
export function stillCss(doc: GradientDocument) {
	const field = doc.field;
	if (field?.mode !== "still")
		throw new Error("Choose Still for editable CSS.");
	const [width, height] = doc.aspectRatio.split(":").map(Number);
	const aspect = width / height;
	const span = 0.2 + 1.5 * (field.spread / 100);
	const x = field.x / 100;
	const y = field.y / 100;
	const origin = `at ${percent(x)} ${percent(y)}`;
	const style = field.variant ?? "linear";
	let direction: string;
	let offset = 0;
	let scale = 1;
	if (style === "conic") {
		direction = `from ${field.angle + 270}deg ${origin}`;
		scale = 0.5;
	} else if (style === "radial") {
		// The shader measures all distances in units of canvas height.
		direction = `ellipse ${percent(span / aspect)} ${percent(span)} ${origin}`;
	} else {
		const angle = (field.angle * Math.PI) / 180;
		const dx = -Math.sin(angle) * aspect;
		const dy = Math.cos(angle);
		const length = Math.abs(dx) + Math.abs(dy);
		scale = span / length;
		offset = 0.5 + ((x - 0.5) * dx + (y - 0.5) * dy - span / 2) / length;
		direction = `${field.angle + 180}deg`;
	}

	const variables = Object.fromEntries(
		field.palette.map((color, i) => [`--colour-${i + 1}`, color]),
	);
	const stops: { color: string; at: number }[] = [];
	const samples = 6;
	for (let step = 0; step <= 5 * samples; step++) {
		const slot = 1 + Math.floor(step / samples);
		const f = (step % samples) / samples;
		const a = `var(--colour-${slot})`;
		const color =
			f === 0
				? a
				: `color-mix(in oklab, ${a}, var(--colour-${slot + 1}) ${percent(smoothstep(f))})`;
		const t = position(step / (5 * samples), field.softness / 100);
		stops.push({ color, at: offset + t * scale });
	}
	// The conic shader mirrors the ramp about the ray opposite its seam.
	if (style === "conic") {
		for (const { color, at } of stops.slice().reverse()) {
			if (at < 0.5) stops.push({ color, at: 1 - at });
		}
	}
	const ramp = stops
		.map(({ color, at }) => `${color} ${percent(at)}`)
		.join(",\n    ");
	return {
		variables,
		backgroundImage: `${style}-gradient(${direction} in oklab,\n    ${ramp}\n  )`,
	};
}
