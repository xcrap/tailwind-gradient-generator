import {
	drawSnapshot,
	type GradientDocument,
	type Headline,
	headlineCss,
	isStaticFieldMode,
	loopPhase,
	playReach,
} from "@/lib/gradients";
import { HEADLINE_LOOP } from "@/lib/gradients/export";
import {
	type Ink,
	minimumContrast,
	readableOpacity,
	type TextArea,
} from "./contrast";

/** WCAG AA for body text. Headlines may go down to 3, but moving artwork needs
 * the margin. */
export const READABLE = 4.5;
const SCREENS = [
	{ width: 1440, height: 900 },
	{ width: 820, height: 1180 },
	{ width: 390, height: 844 },
];

export interface HeadlineCheck {
	/** The headline with the lightest tint that keeps it readable. */
	headline: Headline;
	/** The lowest contrast it reaches, on any screen at any moment. */
	ratio: number;
}

type Frames = { image: ImageData; lines: TextArea[] }[];

/** Lays the exported markup out at one screen size and finds its lines. */
function textLines(headline: Headline, width: number, height: number) {
	const host = document.createElement("div");
	host.setAttribute("aria-hidden", "true");
	host.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${height}px;contain:strict`;
	const root = host.attachShadow({ mode: "open" });
	const style = document.createElement("style");
	style.textContent = headlineCss(headline, "hero");
	const title = document.createElement("h1");
	title.className = "hero-title";
	title.textContent = headline.text;
	let box: HTMLElement = title;
	for (const name of ["area", "shade", "stage"]) {
		const parent = document.createElement("div");
		parent.className = `hero-${name}`;
		parent.append(box);
		box = parent;
	}
	root.append(style, box);
	document.body.append(host);
	try {
		const origin = host.getBoundingClientRect();
		const range = document.createRange();
		range.selectNodeContents(title);
		return Array.from(range.getClientRects())
			.filter((rect) => rect.width > 0)
			.map((rect) => ({
				// Other devices have other fonts, so allow the lines to run wider.
				left: rect.left - origin.left - width * 0.03,
				right: rect.right - origin.left + width * 0.03,
				top: rect.top - origin.top - rect.height * 0.15,
				bottom: rect.bottom - origin.top + rect.height * 0.15,
			}));
	} finally {
		host.remove();
	}
}

function lightest(frames: Frames, headline: Headline): HeadlineCheck {
	const opacity = Math.max(
		headline.opacity,
		readableOpacity(frames, headline.ink, READABLE),
	);
	const ratio = Math.min(
		...frames.map(
			({ image, lines }) =>
				minimumContrast(image, lines, headline.ink, opacity) ?? Infinity,
		),
	);
	return { headline: { ...headline, opacity }, ratio };
}

/** Checks the headline over a whole loop of the artwork on three screens. The
 * exported page plays that same loop, so nothing it shows goes unchecked. */
export async function checkHeadline(
	doc: GradientDocument,
	headline: Headline,
): Promise<HeadlineCheck> {
	const field = doc.field;
	const moving = !isStaticFieldMode(field.mode) && field.speed > 0;
	// A quarter turn each way from the start covers every phase of the swing.
	const moments = moving
		? Array.from({ length: 9 }, (_, i) =>
				loopPhase(
					field.phase,
					playReach(field.speed, HEADLINE_LOOP),
					(i - 4) / 16,
				),
			)
		: [field.phase];
	const frames: Frames = [];
	for (const screen of SCREENS) {
		const scale = 280 / Math.max(screen.width, screen.height);
		const width = Math.round(screen.width * scale);
		const height = Math.round(screen.height * scale);
		const lines = textLines(headline, screen.width, screen.height).map(
			(line) => ({
				left: line.left * scale,
				right: line.right * scale,
				top: line.top * scale,
				bottom: line.bottom * scale,
			}),
		);
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext("2d", { willReadFrequently: true });
		if (!context) throw new Error("The headline could not be checked.");
		for (const phase of moments) {
			drawSnapshot(doc, phase, width, height, context);
			frames.push({ image: context.getImageData(0, 0, width, height), lines });
		}
		// Give the page a moment between screens.
		await new Promise((resolve) => setTimeout(resolve));
	}
	return lightest(frames, headline);
}

/** The gentlest way to make text readable: whichever of white and black needs
 * less tint, preferring the current one when they are close. */
export function readableChoice(
	frames: Frames,
	ink: Ink,
): { ink: Ink; opacity: number } {
	const other: Ink = ink === "light" ? "dark" : "light";
	const stay = readableOpacity(frames, ink, READABLE);
	const change = readableOpacity(frames, other, READABLE);
	return stay <= change + 10
		? { ink, opacity: stay }
		: { ink: other, opacity: change };
}
