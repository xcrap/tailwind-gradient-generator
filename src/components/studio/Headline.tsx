import { X } from "lucide-react";
import {
	type RefObject,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	drawSnapshot,
	type GradientDocument,
	isStaticFieldMode,
	type Headline as Settings,
	svgDataUrl,
	shadeColor as tint,
} from "@/lib/gradients";
import { type Ink, minimumContrast, type TextArea } from "./contrast";
import { IconButton, RangeField, Segmented } from "./controls";
import { READABLE, readableChoice } from "./readability";
import "./headline.css";

type PreviewProps = {
	settings: Settings;
	textRef: RefObject<HTMLParagraphElement | null>;
};
type PanelProps = PreviewProps & {
	getSnapshot: () => GradientDocument;
	onChange: (next: Settings) => void;
	onClose: () => void;
};
type Sample = {
	ratio: number;
	image: string;
	second: number;
	moving: boolean;
	/** Untinted frames, kept to work out the tint they need. */
	frames: { image: ImageData; lines: TextArea[] }[];
};
export const DEFAULT_HEADLINE: Settings = {
	text: "A softer\nkind of light.",
	ink: "light",
	align: "left",
	y: 50,
	opacity: 0,
};

const noop = () => {};

export function HeadlineOverlay({ settings, textRef }: PreviewProps) {
	useLayoutEffect(() => {
		const label = textRef.current;
		const area = label?.parentElement;
		if (!area || !label || !settings.text) return;
		// Respect the responsive display size unless the wrapped lines overflow.
		const fit = () => {
			label.style.fontSize = "";
			const limit = area.getBoundingClientRect().height;
			if (!limit || label.getBoundingClientRect().height <= limit) return;
			let high = parseFloat(getComputedStyle(label).fontSize);
			let low = 0;
			for (let step = 0; step < 9; step++) {
				const size = (low + high) / 2;
				label.style.fontSize = `${size}px`;
				if (label.getBoundingClientRect().height > limit) high = size;
				else low = size;
			}
			label.style.fontSize = `${low}px`;
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(area);
		document.fonts?.addEventListener("loadingdone", fit);
		return () => {
			observer.disconnect();
			document.fonts?.removeEventListener("loadingdone", fit);
		};
	}, [settings.text, textRef]);

	return (
		<div
			className="gp-headline"
			aria-hidden="true"
			style={{
				background: tint(settings),
				color: settings.ink === "light" ? "white" : "black",
			}}
		>
			<div className="gp-headline__area">
				<p
					ref={textRef}
					style={{
						textAlign: settings.align,
						top: `${settings.y}%`,
						transform: `translateY(-${settings.y}%)`,
					}}
				>
					{settings.text}
				</p>
			</div>
		</div>
	);
}

async function sampleArtwork(
	doc: GradientDocument,
	label: HTMLParagraphElement,
	settings: Settings,
) {
	const bounds = label.closest(".gp-headline").getBoundingClientRect();
	const scale = 420 / Math.max(bounds.width, bounds.height);
	if (!Number.isFinite(scale)) return null;
	const canvas = document.createElement("canvas");
	const w = Math.max(1, Math.round(bounds.width * scale));
	canvas.width = w;
	const h = Math.max(1, Math.round(bounds.height * scale));
	canvas.height = h;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) throw Error("Canvas unavailable");
	const range = document.createRange();
	range.selectNodeContents(label);
	const lines = Array.from(range.getClientRects())
		.filter((rect) => rect.width > 0)
		.map((rect) => ({
			left: (rect.left - bounds.left) * scale,
			top: (rect.top - bounds.top) * scale,
			right: (rect.right - bounds.left) * scale,
			bottom: (rect.bottom - bounds.top) * scale,
		}));
	if (!lines.length) return null;
	const field = doc.field;
	const moving = field && !isStaticFieldMode(field.mode) && field.speed > 0;
	let legacy: HTMLImageElement | undefined;
	if (!field) {
		legacy = new Image();
		legacy.src = svgDataUrl(doc);
		await legacy.decode();
	}
	let worst: Sample | null = null;
	const frames: Sample["frames"] = [];
	for (const second of moving ? [0, 2, 4, 6, 8, 10, 12] : [0]) {
		if (field)
			drawSnapshot(doc, field.phase + second * field.speed * 0.0065, w, h, ctx);
		else ctx.drawImage(legacy, 0, 0, w, h);
		frames.push({ image: ctx.getImageData(0, 0, w, h), lines });
		ctx.fillStyle = tint(settings);
		ctx.fillRect(0, 0, w, h);
		const ratio = minimumContrast(
			ctx.getImageData(0, 0, w, h),
			lines,
			settings.ink,
		);
		if (ratio === null || (worst && ratio >= worst.ratio)) continue;
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = settings.ink === "light" ? "white" : "black";
		ctx.shadowBlur = 2;
		ctx.shadowColor = settings.ink === "light" ? "black" : "white";
		for (const line of lines)
			ctx.strokeRect(
				line.left,
				line.top,
				line.right - line.left,
				line.bottom - line.top,
			);
		ctx.shadowBlur = 0;
		worst = { ratio, second, moving, image: canvas.toDataURL(), frames };
	}
	return worst;
}

export function HeadlinePanel({
	getSnapshot,
	settings,
	textRef,
	onChange,
	onClose,
}: PanelProps) {
	const inputId = useId();
	const panel = useRef<HTMLElement>(null);
	// Opening from Presets also reveals a previously hidden scroll container.
	useLayoutEffect(() => {
		const frame = requestAnimationFrame(() =>
			panel.current?.scrollIntoView({ block: "start", behavior: "instant" }),
		);
		return () => cancelAnimationFrame(frame);
	}, []);
	const [sample, setSample] = useState<Sample | null>(null);
	const [error, setError] = useState(false);
	const patch = (changes: Partial<Settings>) =>
		onChange({ ...settings, ...changes });
	useEffect(() => {
		const label = textRef.current;
		if (!label) return;
		let timer = 0,
			revision = 0;
		const refresh = () => {
			const request = ++revision;
			window.clearTimeout(timer);
			setSample(null);
			setError(false);
			if (!settings.text.trim()) return;
			timer = window.setTimeout(async () => {
				try {
					const next = await sampleArtwork(getSnapshot(), label, settings);
					if (request === revision) setSample(next);
				} catch {
					if (request === revision) setError(true);
				}
			}, 220);
		};
		const observer = new ResizeObserver(refresh);
		observer.observe(label);
		observer.observe(label.closest(".gp-headline"));
		document.fonts?.addEventListener("loadingdone", refresh);
		refresh();
		return () => {
			++revision;
			window.clearTimeout(timer);
			observer.disconnect();
			document.fonts?.removeEventListener("loadingdone", refresh);
		};
	}, [settings, getSnapshot, textRef]);
	return (
		<section
			ref={panel}
			className="gp-section gp-readability"
			aria-label="Headline preview"
		>
			<div className="gp-section__head">
				<h2 className="gp-overline">Headline preview</h2>
				<IconButton label="Hide headline" onClick={onClose}>
					<X size={15} />
				</IconButton>
			</div>
			<div>
				<label className="gp-label" htmlFor={inputId}>
					Your headline
				</label>
				<textarea
					id={inputId}
					className="gp-input"
					value={settings.text}
					rows={2}
					maxLength={100}
					onChange={(event) => patch({ text: event.target.value })}
				/>
			</div>
			<Segmented
				label="Alignment"
				value={settings.align}
				onChange={(align: Settings["align"]) => patch({ align })}
				options={[
					{ value: "left", label: "Left" },
					{ value: "center", label: "Centre" },
					{ value: "right", label: "Right" },
				]}
			/>
			<RangeField
				label="Vertical position"
				value={settings.y}
				min={0}
				max={100}
				unit="%"
				onChange={(y) => patch({ y })}
				onCommit={noop}
			/>
			<Segmented
				label="Text colour"
				value={settings.ink}
				onChange={(ink: Ink) => patch({ ink })}
				options={[
					{ value: "light", label: "White" },
					{ value: "dark", label: "Black" },
				]}
			/>
			<RangeField
				label={settings.ink === "light" ? "Dark overlay" : "Light overlay"}
				min={0}
				max={100}
				unit="%"
				value={settings.opacity}
				onChange={(opacity) => patch({ opacity })}
				onCommit={noop}
			/>
			<div aria-live="polite">
				{sample ? (
					<figure className="gp-contrast">
						<img
							src={sample.image}
							alt="Sampled background with each line of text outlined"
						/>
						<figcaption>
							<strong data-low={sample.ratio < 3 || undefined}>
								{sample.ratio.toFixed(2)}:1
							</strong>
							<span>
								{sample.ratio < 3 ? "Low contrast" : "Minimum contrast"}
							</span>
							<span className="gp-note">
								{sample.moving
									? `Weakest of 7 frames at +${sample.second} s`
									: "Still frame"}
							</span>
						</figcaption>
					</figure>
				) : (
					<p className="gp-note">
						{error
							? "Contrast unavailable for this preview."
							: settings.text.trim()
								? "Sampling contrast…"
								: "Enter a headline to check contrast."}
					</p>
				)}
			</div>
			{sample && sample.ratio < READABLE && (
				<button
					type="button"
					className="gp-button"
					onClick={() => patch(readableChoice(sample.frames, settings.ink))}
				>
					Make readable
				</button>
			)}
			<p className="gp-note">
				Estimated across the outlined text area. Export to HTML or React to take
				the text with you.
			</p>
		</section>
	);
}
