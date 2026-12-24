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

const swatch = (index: number) => `var(--colour-${index + 1})`;
const mix = (from: string, to: string, amount: number) =>
	amount === 0
		? from
		: `color-mix(in oklab, ${from}, ${to} ${percent(amount)})`;

function easedColor(at: number) {
	const slot = Math.floor(at);
	return mix(swatch(slot), swatch(slot + 1), smoothstep(at - slot));
}

// The same rounded ramp as rampLab() in the shader. Every weight is positive,
// so nested color-mix() reproduces it and each swatch stays a live variable.
function smoothColor(at: number) {
	const end = Math.min(at, 5 - at) * 2;
	if (end < 1) {
		const amount = end * end * (1 - end / 2);
		return at < 2.5
			? mix(swatch(0), swatch(1), amount)
			: mix(swatch(5), swatch(4), amount);
	}
	const near = Math.min(4, Math.round(at));
	const x = at - near;
	const before = (0.5 - x) ** 2 / 2;
	const after = (0.5 + x) ** 2 / 2;
	const sides = mix(
		swatch(near - 1),
		swatch(near + 1),
		after / (before + after),
	);
	return mix(sides, swatch(near), 1 - before - after);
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

	const smooth = field.look === 2;
	const variables = Object.fromEntries(
		field.palette.map((color, i) => [`--colour-${i + 1}`, color]),
	);
	const stops: { color: string; at: number }[] = [];
	const samples = 6;
	for (let step = 0; step <= 5 * samples; step++) {
		const color = smooth
			? smoothColor(step / samples)
			: easedColor(step / samples);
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
