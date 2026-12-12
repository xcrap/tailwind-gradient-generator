import {
	createFieldProgram,
	FIELD_FRAGMENT,
	FIELD_VERTEX,
	fieldDataUrl,
	fieldPngBlob,
} from "./field";
import { validateDocument } from "./model";
import { getDimensions, renderSVG, svgDataUrl } from "./render";
import { stillCss } from "./still";
import {
	type CodeFormat,
	type ExportFormat,
	type GradientDocument,
	isStaticFieldMode,
} from "./types";

const escapeHTML = (text: string) =>
	text.replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] ?? c,
	);

export type BackgroundStyle = "embedded" | "linked" | "editable";

export function exportDimensions(
	doc: GradientDocument,
	format: ExportFormat,
	style: BackgroundStyle = "embedded",
	width = 1920,
) {
	if (format === "png") return getDimensions(doc.aspectRatio, width);
	if (format === "svg") return getDimensions(doc.aspectRatio);
	if (
		doc.field &&
		style !== "editable" &&
		(format === "css" || format === "tailwind")
	)
		return getDimensions(doc.aspectRatio, 1280);
	return null;
}

export function exportFileName(doc: GradientDocument, format: ExportFormat) {
	const stem =
		doc.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "") || "gradient";
	return format === "tailwind" ? `${stem}-tailwind.html` : `${stem}.${format}`;
}

// Keep the expensive image bytes for this frozen document only. CSS, Tailwind,
// linked assets and PNG downloads of the same size can share a single render.
export function createExportSession(input: GradientDocument) {
	const doc = validateDocument(input);
	if (!doc) throw new Error("This gradient project is invalid.");
	const images = new Map<number, string>();
	const image = (width: number) => {
		const cached = images.get(width);
		if (cached) return cached;
		const url = doc.field ? fieldDataUrl(doc, width) : svgDataUrl(doc);
		images.set(width, url);
		return url;
	};
	const code = (format: CodeFormat, style: BackgroundStyle = "embedded") => {
		if (format === "json") return JSON.stringify(doc, null, 2);
		if (doc.field) return exportFieldCode(doc, format, style, image);
		return legacyCode(doc, format);
	};
	const png = async (width: number) => {
		const data = images.get(width);
		if (!doc.field || !data) return pngBlob(doc, width);
		const bytes = atob(data.slice(data.indexOf(",") + 1));
		const buffer = new Uint8Array(bytes.length);
		for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
		return new Blob([buffer], { type: "image/png" });
	};
	return { image, code, png };
}

export function exportCode(
	input: GradientDocument,
	format: CodeFormat,
	style?: BackgroundStyle,
) {
	return createExportSession(input).code(format, style);
}

function legacyCode(
	doc: GradientDocument,
	format: Exclude<CodeFormat, "json">,
) {
	if (format === "svg") return renderSVG(doc);
	const url = svgDataUrl(doc).replace(/'/g, "%27");
	const ratio = doc.aspectRatio.replace(":", " / ");
	const css = `/* Gradient Generator — SVG-powered CSS preserves every layer and effect. */\n.gradient-generator {\n  background-color: ${doc.background};\n  background-image: url("${url}");\n  background-size: 100% 100%;\n  background-repeat: no-repeat;\n  aspect-ratio: ${ratio};\n  width: 100%;\n  overflow: hidden;\n}`;
	if (format === "css") return css;
	if (format === "tailwind")
		return `<!-- Tailwind CSS v4. The inline SVG background preserves all layers and effects. -->\n<div class="relative w-full overflow-hidden bg-no-repeat bg-[length:100%_100%]"\n  style="aspect-ratio: ${ratio}; background-color: ${doc.background}; background-image: url('${url}');">\n  <!-- Your content -->\n</div>`;
	return `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${escapeHTML(doc.name)}</title>\n  <style>\n    body { margin: 0; background: ${doc.background}; }\n    ${css}\n  </style>\n</head>\n<body>\n  <div class="gradient-generator"></div>\n</body>\n</html>`;
}

async function pngBlob(doc: GradientDocument, width: number): Promise<Blob> {
	const dimensions = getDimensions(doc.aspectRatio, width);
	if (doc.field) return fieldPngBlob(doc, dimensions.width);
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
				"PNG export is not available in this browser. Use SVG instead.",
			);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		return await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(
				(blob) =>
					blob
						? resolve(blob)
						: reject(
								new Error("Could not create the PNG. Try a smaller size."),
							),
				"image/png",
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
		tailwind: "text/html",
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
	if (format === "png") blob = await session.png(width);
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

function exportFieldCode(
	doc: GradientDocument,
	format: Exclude<CodeFormat, "json">,
	style: BackgroundStyle,
	image: (width: number) => string,
): string {
	const ratio = doc.aspectRatio.replace(":", " / ");
	if (format === "html") {
		// The factory has no module-scope dependencies, so its compiled function can
		// ship alongside the exact same shaders without a bundler or CDN dependency.
		const config = JSON.stringify(doc).replace(/</g, "\\u003c");
		return `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHTML(doc.name)}</title>
<style>html,body{margin:0;height:100%;background:${doc.background}}canvas{display:block;width:100%;height:100%}p{color:#eee;font:16px system-ui;padding:2rem}</style></head>
<body><canvas id="gradient" role="img" aria-label="${escapeHTML(doc.name)}">A softly moving gradient.</canvas>
<script>
const createProgram=${createFieldProgram.toString()};
const vertex=${JSON.stringify(FIELD_VERTEX)};
const fragment=${JSON.stringify(FIELD_FRAGMENT)};
const scene=${config};
const animated=${!!doc.field && !isStaticFieldMode(doc.field.mode) && doc.field.speed > 0};
const canvas=document.getElementById('gradient');
try{
 const renderer=createProgram(canvas,vertex,fragment);
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let last=0,elapsed=0,frame=0;
 function draw(now){
  if(last&&animated&&!document.hidden&&!reduced.matches)elapsed+=Math.min((now-last)/1000,.1);last=now;
  const dpr=Math.min(devicePixelRatio||1,2);
  renderer.render(scene,scene.field.phase+elapsed*scene.field.speed/100*.65,Math.round(canvas.clientWidth*dpr),Math.round(canvas.clientHeight*dpr));
  if(animated&&!reduced.matches&&!document.hidden)frame=requestAnimationFrame(draw);
 }
 function refresh(){cancelAnimationFrame(frame);last=0;frame=requestAnimationFrame(draw);}
 addEventListener('resize',refresh);
 reduced.addEventListener('change',refresh);
 document.addEventListener('visibilitychange',refresh);
 refresh();
}catch(error){canvas.outerHTML='<p>This background requires WebGL graphics acceleration.</p>';}
</script></body></html>`;
	}
	if (style === "editable" && (format === "css" || format === "tailwind")) {
		const { variables, backgroundImage } = stillCss(doc);
		const palette = Object.entries(variables)
			.map(([name, value]) => `${name}: ${value};`)
			.join("\n  ");
		const styles = `${palette}\n  aspect-ratio: ${ratio};\n  background-image: ${backgroundImage};`;
		if (format === "tailwind")
			return `<div class="relative w-full" style="\n  ${styles}\n">\n  <!-- Your content -->\n</div>`;
		return `.gradient-generator {\n  width: 100%;\n  ${styles}\n}`;
	}
	const size = exportDimensions(doc, format, style);
	const url =
		style === "linked" && format !== "svg"
			? exportFileName(doc, "png")
			: image(size.width);
	if (format === "svg")
		return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}"><title>${escapeHTML(doc.name)}</title><desc>Still frame from a procedural gradient. The artwork is an embedded PNG image.</desc><image width="100%" height="100%" href="${url}"/></svg>`;
	if (format === "tailwind")
		return `<!-- Tailwind CSS v4. Still frame from Gradient Generator. Use HTML export for a live animated canvas. -->\n<div class="relative w-full bg-cover bg-center" style="aspect-ratio:${ratio};background-image:url('${url}')">\n  <!-- Your content -->\n</div>`;
	return `/* Gradient Generator: a captured still frame. Use HTML export for animation. */\n.gradient-generator {\n  width: 100%;\n  aspect-ratio: ${ratio};\n  background: ${doc.background} url("${url}") center / cover no-repeat;\n}`;
}
