import {
	approximateFrame,
	type GradientApproximation,
	sampleSize,
} from "./approximate";
import {
	canEncodeWebp,
	createFieldProgram,
	drawSnapshot,
	fallbackGradient,
	fieldDataUrl,
	fieldImageBlob,
} from "./field";
import { headlineCss, readableColors } from "./headline";
import { validateDocument } from "./model";
import { getDimensions, renderSVG, svgDataUrl } from "./render";
import { playField } from "./runtime";
import { FIELD_VERTEX, fieldFragment } from "./shader";
import { stillCss } from "./still";
import {
	type CodeFormat,
	type ExportFormat,
	type FieldMode,
	type GradientDocument,
	type Headline,
	type ImageFormat,
	isStaticFieldMode,
} from "./types";
import { videoSize } from "./video";

const escapeHTML = (text: string) =>
	text.replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] ?? c,
	);

/** "native" is a background drawn by CSS gradients, with no image. */
export type BackgroundStyle = "embedded" | "linked" | "native";

/** Still artwork is a CSS gradient at heart. Soft fields can be approximated,
 * while the hard edges of retro and pattern artwork cannot. */
export function nativeCss(mode?: FieldMode) {
	if (mode === "still") return "editable";
	if (!mode || mode === "retro" || mode === "pattern") return null;
	return "approximate";
}

function approximate(doc: GradientDocument): GradientApproximation {
	const [w, h] = doc.aspectRatio.split(":").map(Number);
	const { width, height } = sampleSize(w / h);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("The frame could not be read. Try again.");
	// CSS cannot draw the grain, so do not fit it either.
	const smooth = { ...doc, grain: 0 };
	drawSnapshot(smooth, doc.field?.phase ?? 0, width, height, context);
	return approximateFrame(context.getImageData(0, 0, width, height), w / h);
}

export function isImageFormat(format: ExportFormat): format is ImageFormat {
	return format === "png" || format === "webp";
}

/** The image behind CSS and Tailwind code. WebP is small enough to cover a
 * desktop hero, while PNG keeps every speck of grain and needs a smaller size. */
export function siteImage(): { format: ImageFormat; width: number } {
	return canEncodeWebp()
		? { format: "webp", width: 1920 }
		: { format: "png", width: 1280 };
}

export function exportDimensions(
	doc: GradientDocument,
	format: ExportFormat,
	style: BackgroundStyle = "embedded",
	width = 1920,
) {
	if (isImageFormat(format)) return getDimensions(doc.aspectRatio, width);
	if (format === "mp4") return videoSize(doc, width);
	if (format === "svg") return getDimensions(doc.aspectRatio);
	if (
		doc.field &&
		style !== "native" &&
		(format === "css" || format === "tailwind")
	)
		return getDimensions(doc.aspectRatio, siteImage().width);
	return null;
}

function fileStem(doc: GradientDocument) {
	return (
		doc.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "") || "gradient"
	);
}

/** A React component name, such as CobaltVeil. */
export function componentName(doc: GradientDocument) {
	const name = fileStem(doc)
		.split("-")
		.map((word) => word[0].toUpperCase() + word.slice(1))
		.join("");
	return /^[A-Z]/.test(name) ? name : `Gradient${name}`;
}

export function exportFileName(doc: GradientDocument, format: ExportFormat) {
	if (format === "react") return `${componentName(doc)}.tsx`;
	const extension = format === "tailwind" ? "tailwind.css" : format;
	return `${fileStem(doc)}.${extension}`;
}

// A utility with one of these names would merge with a built-in, such as
// bg-cover or bg-red-500.
const TAILWIND_BACKGROUNDS =
	/^(auto|cover|contain|fixed|local|scroll|none|black|white|transparent|current|inherit|radial|conic|center|(no-)?repeat(-.+)?|(top|bottom|left|right)(-(top|bottom|left|right))?|linear-to-.+|(blend|clip|origin)-.+|[a-z]+-\d+)$/;

/** The name shared by the bg-* utility and the palette's color-* variables. */
export function tailwindName(doc: GradientDocument) {
	const stem = fileStem(doc);
	return TAILWIND_BACKGROUNDS.test(stem) ? `${stem}-gradient` : stem;
}

/** CSS for Tailwind v4. Longhand properties keep the utility ahead of the
 * built-ins in the stylesheet, so bg-left or bg-contain can still adjust it. */
function tailwindCode(
	doc: GradientDocument,
	declarations: string[],
	note = "",
) {
	const name = tailwindName(doc);
	const palette = doc.field?.palette ?? [];
	const ratio = doc.aspectRatio.replace(":", "/");
	const colors = palette.length
		? `\n   Its colours work everywhere, as in text-${name}-${palette.length} or border-${name}-1.`
		: "";
	const theme = palette.length
		? `@theme {\n${palette.map((color, i) => `  --color-${name}-${i + 1}: ${color};`).join("\n")}\n}\n\n`
		: "";
	return `/* Tailwind CSS v4. Add this below @import "tailwindcss", then use
   <section class="bg-${name} aspect-${ratio}">Your content</section>${colors}${note && `\n   ${note}`} */
${theme}@utility bg-${name} {\n${declarations.map((line) => `  ${line};`).join("\n")}\n}`;
}

// Keep the expensive image bytes for this frozen document only. CSS, Tailwind,
// linked assets and downloads of the same size can share a single render.
export function createExportSession(input: GradientDocument) {
	const doc = validateDocument(input);
	if (!doc) throw new Error("This gradient project is invalid.");
	const images = new Map<string, string>();
	const image = (width: number, format: ImageFormat = "png") => {
		const key = `${format} ${width}`;
		const cached = images.get(key);
		if (cached) return cached;
		const url = doc.field
			? fieldDataUrl(doc, width, doc.field.phase, format)
			: svgDataUrl(doc);
		images.set(key, url);
		return url;
	};
	let approximation: GradientApproximation | undefined;
	/** Native gradients for this frame, and how far they are from it. */
	const native = (): NativeBackground => {
		const kind = nativeCss(doc.field?.mode);
		if (kind === "editable") return stillCss(doc);
		if (!kind)
			throw new Error("Choose a soft gradient style for CSS gradients.");
		approximation ??= approximate(doc);
		return { variables: {}, ...approximation };
	};
	const code = (
		format: CodeFormat,
		style: BackgroundStyle = "embedded",
		headline?: Headline,
	) => {
		if (format === "json") return JSON.stringify(doc, null, 2);
		if (doc.field && format === "html") return pageCode(doc, headline);
		if (doc.field && format === "react") return componentCode(doc, headline);
		if (doc.field && format !== "html" && format !== "react")
			return exportFieldCode(doc, format, style, image, native);
		return legacyCode(doc, format);
	};
	const blob = async (width: number, format: ImageFormat = "png") => {
		const data = images.get(`${format} ${width}`);
		if (!doc.field || !data) return imageBlob(doc, width, format);
		const bytes = atob(data.slice(data.indexOf(",") + 1));
		const buffer = new Uint8Array(bytes.length);
		for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
		return new Blob([buffer], { type: `image/${format}` });
	};
	return { image, native, code, blob };
}

export function exportCode(
	input: GradientDocument,
	format: CodeFormat,
	style?: BackgroundStyle,
	headline?: Headline,
) {
	return createExportSession(input).code(format, style, headline);
}

function legacyCode(
	doc: GradientDocument,
	format: Exclude<CodeFormat, "json">,
) {
	if (format === "svg") return renderSVG(doc);
	if (format === "react")
		throw new Error("Layered scenes export as SVG, CSS or HTML.");
	const url = svgDataUrl(doc).replace(/'/g, "%27");
	const ratio = doc.aspectRatio.replace(":", " / ");
	const css = `/* Gradient Generator — SVG-powered CSS preserves every layer and effect. */\n.gradient-generator {\n  background-color: ${doc.background};\n  background-image: url("${url}");\n  background-size: 100% 100%;\n  background-repeat: no-repeat;\n  aspect-ratio: ${ratio};\n  width: 100%;\n  overflow: hidden;\n}`;
	if (format === "css") return css;
	if (format === "tailwind")
		return tailwindCode(doc, [
			`background-color: ${doc.background}`,
			`background-image: url("${url}")`,
			"background-size: 100% 100%",
			"background-repeat: no-repeat",
		]);
	return `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${escapeHTML(doc.name)}</title>\n  <style>\n    body { margin: 0; background: ${doc.background}; }\n    ${css}\n  </style>\n</head>\n<body>\n  <div class="gradient-generator"></div>\n</body>\n</html>`;
}

async function imageBlob(
	doc: GradientDocument,
	width: number,
	format: ImageFormat,
): Promise<Blob> {
	const dimensions = getDimensions(doc.aspectRatio, width);
	if (doc.field) return fieldImageBlob(doc, dimensions.width, format);
	const source = renderSVG(doc).replace(
		/width="\d+" height="\d+"/,
		`width="${dimensions.width}" height="${dimensions.height}"`,
	);
	const url = URL.createObjectURL(
		new Blob([source], { type: "image/svg+xml;charset=utf-8" }),
	);
	try {
		const image = new Image();
		image.decoding = "async";
		await new Promise<void>((resolve, reject) => {
			const timer = window.setTimeout(
				() =>
					reject(
						new Error(
							"The image took too long to render. Try a smaller export.",
						),
					),
				15000,
			);
			image.onload = () => {
				window.clearTimeout(timer);
				resolve();
			};
			image.onerror = () => {
				window.clearTimeout(timer);
				reject(
					new Error(
						"Your browser could not render this gradient. Try SVG export.",
					),
				);
			};
			image.src = url;
		});
		const canvas = document.createElement("canvas");
		canvas.width = dimensions.width;
		canvas.height = dimensions.height;
		const context = canvas.getContext("2d");
		if (!context)
			throw new Error(
				"Image export is not available in this browser. Use SVG instead.",
			);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		return await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(
				(blob) =>
					blob?.type === `image/${format}`
						? resolve(blob)
						: reject(
								new Error("Could not create the image. Try a smaller size."),
							),
				`image/${format}`,
				0.95,
			),
		);
	} finally {
		URL.revokeObjectURL(url);
	}
}

export function codeBlob(format: CodeFormat, code: string) {
	const mime = {
		svg: "image/svg+xml",
		css: "text/css",
		html: "text/html",
		react: "text/plain",
		tailwind: "text/css",
		json: "application/json",
	};
	return new Blob([code], { type: `${mime[format]};charset=utf-8` });
}

export function saveExport(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.appendChild(link);
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportDownload(
	input: GradientDocument,
	format: ExportFormat,
	width = 1920,
): Promise<void> {
	const session = createExportSession(input);
	let blob: Blob;
	if (isImageFormat(format)) blob = await session.blob(width, format);
	else if (format === "mp4") throw new Error("Use encodeLoop to make a video.");
	else {
		let code = session.code(format);
		if (format === "svg") {
			const size = getDimensions(input.aspectRatio, width);
			code = code.replace(
				/width="\d+" height="\d+"/,
				`width="${size.width}" height="${size.height}"`,
			);
		}
		blob = codeBlob(format, code);
	}
	saveExport(blob, exportFileName(input, format));
}

/** Text over moving colour can only be checked if the motion stays in bounds,
 * so artwork with a headline swings through this many seconds and returns. */
export const HEADLINE_LOOP = 24;

/** Everything the artwork needs to run anywhere: no bundler, server or CDN.
 * The functions have no module-scope dependencies, so they can ship as text
 * beside the exact shader the studio draws with. */
function playerSource(doc: GradientDocument, headline?: Headline) {
	const { mode, speed } = doc.field;
	const scene: GradientDocument = { ...doc, layers: [] };
	return `const createProgram=${createFieldProgram.toString()};
const play=${playField.toString()};
const vertex=${JSON.stringify(FIELD_VERTEX)};
const fragment=${JSON.stringify(fieldFragment(mode))};
const scene=${JSON.stringify(scene).replace(/</g, "\\u003c")};
const animated=${!isStaticFieldMode(mode) && speed > 0};
const loop=${headline ? HEADLINE_LOOP : 0};`;
}

const plainBackground = (
	field: GradientDocument["field"],
	headline?: Headline,
) =>
	fallbackGradient(
		headline
			? { ...field, palette: readableColors(field.palette, headline) }
			: field,
	);

function pageCode(doc: GradientDocument, headline?: Headline) {
	const name = escapeHTML(doc.name);
	const canvas = headline
		? '<canvas id="gradient" aria-hidden="true"></canvas>'
		: `<canvas id="gradient" role="img" aria-label="${name}">A softly moving gradient.</canvas>`;
	const title = headline
		? `
<div class="hero-stage"><div class="hero-shade"><div class="hero-area"><h1 class="hero-title">${escapeHTML(headline.text)}</h1></div></div></div>`
		: "";
	return `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title>
<style>html,body{margin:0;height:100%}
.hero{position:relative;height:100%;overflow:hidden;background:${doc.background} ${plainBackground(doc.field, headline)}}
canvas{display:block;width:100%;height:100%}${headline ? `\n${headlineCss(headline, "hero")}` : ""}</style></head>
<body><main class="hero">${canvas}${title}</main>
<script>
${playerSource(doc, headline)}
play(document.getElementById('gradient'),createProgram,vertex,fragment,scene,{animated,loop});
</script></body></html>`;
}

function componentCode(doc: GradientDocument, headline?: Headline) {
	const name = componentName(doc);
	const css = fileStem(doc);
	const about = doc.name.replace(/\*\//g, "");
	const background = JSON.stringify(
		`${doc.background} ${plainBackground(doc.field, headline)}`,
	);
	const text = headline
		? `
      <style>{styles}</style>
      <div className="${css}-stage"><div className="${css}-shade"><div className="${css}-area">
        <h1 className="${css}-title">{headline}</h1>
      </div></div></div>`
		: "";
	const constants = headline
		? `
const headline = ${JSON.stringify(headline.text)};
const styles = ${JSON.stringify(headlineCss(headline, css))};`
		: "";
	return `// @ts-nocheck
"use client";
/* ${about}, from Gradient Generator. React 18 or later, no other packages.
   Give it a size and put anything on top:
   <${name} className="min-h-screen">Your content</${name}> */
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";

${playerSource(doc, headline)}${constants}

type Props = { children?: ReactNode; className?: string; style?: CSSProperties };

export default function ${name}({ children, className, style }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(
    () => play(canvas.current, createProgram, vertex, fragment, scene, { animated, loop }),
    [],
  );
  return (
    <div
      className={className}
      style={{ position: "relative", isolation: "isolate", overflow: "hidden", background: ${background}, ...style }}
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, zIndex: -1, width: "100%", height: "100%" }}
      />${text}
      {children}
    </div>
  );
}`;
}

type NativeBackground = {
	variables: Record<string, string>;
	backgroundImage: string;
	/** Set when the gradients are only an approximation. */
	meanError?: number;
};

/** Mean difference as a share of the full range of a colour channel. */
export function differencePercent(meanError: number) {
	return `${((meanError / 255) * 100).toFixed(1)}%`;
}

function exportFieldCode(
	doc: GradientDocument,
	format: "css" | "tailwind" | "svg",
	style: BackgroundStyle,
	image: (width: number, format?: ImageFormat) => string,
	native: () => NativeBackground,
): string {
	const ratio = doc.aspectRatio.replace(":", " / ");
	if (style === "native" && (format === "css" || format === "tailwind")) {
		const { variables, backgroundImage, meanError } = native();
		const note =
			meanError === undefined
				? ""
				: `Approximation of ${doc.name.replace(/\*\/|-->/g, "")} in CSS gradients, ${differencePercent(meanError)} average difference.`;
		if (format === "tailwind")
			return tailwindCode(
				doc,
				[
					// Still gradients follow the palette, so point them at the theme.
					`background-image: ${backgroundImage.replace(/--colour-/g, `--color-${tailwindName(doc)}-`)}`,
				],
				note,
			);
		const palette = Object.entries(variables)
			.map(([name, value]) => `${name}: ${value};\n  `)
			.join("");
		const styles = `${palette}aspect-ratio: ${ratio};\n  background-image: ${backgroundImage};`;
		return `${note && `/* ${note} */\n`}.gradient-generator {\n  width: 100%;\n  ${styles}\n}`;
	}
	const size = exportDimensions(doc, format, style);
	const url =
		style === "linked" && format !== "svg"
			? `./${exportFileName(doc, siteImage().format)}`
			: image(size.width, format === "svg" ? "png" : siteImage().format);
	if (format === "svg")
		return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}"><title>${escapeHTML(doc.name)}</title><desc>Still frame from a procedural gradient. The artwork is an embedded PNG image.</desc><image width="100%" height="100%" href="${url}"/></svg>`;
	if (format === "tailwind")
		return tailwindCode(doc, [
			`background-color: ${doc.background}`,
			`background-image: url("${url}")`,
			"background-position: center",
			"background-size: cover",
			"background-repeat: no-repeat",
		]);
	return `/* Gradient Generator: a captured still frame. Use HTML export for animation. */\n.gradient-generator {\n  width: 100%;\n  aspect-ratio: ${ratio};\n  background: ${doc.background} url("${url}") center / cover no-repeat;\n}`;
}
