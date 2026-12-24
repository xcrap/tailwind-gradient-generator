import type { createFieldProgram, FieldRenderer } from "./field";
import type { GradientDocument } from "./types";

export interface PlayOptions {
	animated: boolean;
	/** Seconds until the motion returns to where it began. 0 keeps drifting. */
	loop: number;
}

/**
 * Plays a gradient on a canvas and returns a function that stops it.
 *
 * HTML and React exports carry this function as text, so it may only use its
 * arguments and browser globals. The canvas hides itself while there is no
 * graphics context, which lets the page show a plain gradient behind it.
 */
export function playField(
	canvas: HTMLCanvasElement,
	createProgram: typeof createFieldProgram,
	vertex: string,
	fragment: string,
	scene: GradientDocument,
	options: PlayOptions,
): () => void {
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	const rate = scene.field.speed * 0.0065;
	const { animated, loop } = options;
	let renderer: FieldRenderer | null = null;
	let frame = 0;
	let last = 0;
	let elapsed = 0;
	let visible = true;
	// Methods, because some build tools wrap named arrow functions in a helper
	// that would be missing from the exported file.
	const player = {
		moving() {
			return animated && visible && !document.hidden && !reduced.matches;
		},
		draw(now: number) {
			if (last && player.moving())
				elapsed += Math.min((now - last) / 1000, 0.1);
			last = now;
			const ratio = Math.min(devicePixelRatio || 1, 2);
			const width = canvas.clientWidth * ratio;
			const height = canvas.clientHeight * ratio;
			// Soft light needs no more than four million pixels on any screen.
			const scale = Math.min(1, Math.sqrt(4e6 / (width * height || 1)));
			const drift = loop
				? (loop / 4) * Math.sin((elapsed / loop) * 2 * Math.PI)
				: elapsed;
			if (renderer && width && height)
				renderer.render(
					scene,
					scene.field.phase + drift * rate,
					width * scale,
					height * scale,
				);
			if (renderer && player.moving())
				frame = requestAnimationFrame(player.draw);
		},
		refresh() {
			cancelAnimationFrame(frame);
			last = 0;
			frame = requestAnimationFrame(player.draw);
		},
		start() {
			try {
				renderer = createProgram(canvas, vertex, fragment);
				canvas.style.opacity = "";
			} catch {
				renderer = null;
				canvas.style.opacity = "0";
			}
			player.refresh();
		},
		lost(event: Event) {
			// Without this the browser never offers the context back.
			event.preventDefault();
			renderer = null;
			canvas.style.opacity = "0";
		},
	};
	canvas.addEventListener("webglcontextlost", player.lost);
	canvas.addEventListener("webglcontextrestored", player.start);
	reduced.addEventListener("change", player.refresh);
	document.addEventListener("visibilitychange", player.refresh);
	addEventListener("resize", player.refresh);
	const sizes =
		typeof ResizeObserver === "function"
			? new ResizeObserver(player.refresh)
			: null;
	sizes?.observe(canvas);
	const views =
		typeof IntersectionObserver === "function"
			? new IntersectionObserver((entries) => {
					visible = entries[entries.length - 1].isIntersecting;
					player.refresh();
				})
			: null;
	views?.observe(canvas);
	player.start();
	return () => {
		cancelAnimationFrame(frame);
		canvas.removeEventListener("webglcontextlost", player.lost);
		canvas.removeEventListener("webglcontextrestored", player.start);
		reduced.removeEventListener("change", player.refresh);
		document.removeEventListener("visibilitychange", player.refresh);
		removeEventListener("resize", player.refresh);
		sizes?.disconnect();
		views?.disconnect();
		renderer?.dispose();
		renderer = null;
	};
}

/**
 * The phase at `progress` (0 to 1) through a loop. Motion swings out by `reach`
 * and back along a sine, so the last frame meets the first at the same place
 * and speed, in every style.
 */
export const loopPhase = (phase: number, reach: number, progress: number) =>
	phase + reach * Math.sin(progress * 2 * Math.PI);

/** How far playback swings when it loops, at the same average pace as live. */
export const playReach = (speed: number, seconds: number) =>
	(seconds / 4) * speed * 0.0065;
