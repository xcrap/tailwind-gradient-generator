import { useEffect, useId, useRef, useState } from "react";
import {
	FIELD_MODES,
	type FieldMode,
	type GradientDocument,
	previewDataUrl,
} from "@/lib/gradients";
import "./typepicker.css";

export const FIELD_MODE_LABELS: Record<FieldMode, string> = {
	beam: "Light sheet",
	mesh: "Mesh",
	aurora: "Aurora",
	halo: "Halo",
	edge: "Edge light",
	silk: "Silk",
	flow: "Flow",
	still: "Still",
	retro: "Retro",
	pattern: "Patterns",
	glow: "Glow",
	plane: "Plane",
};

/** Two rows of six. Long names sit between short ones, so they never touch. */
const ORDER: FieldMode[] = [
	"glow",
	"plane",
	"flow",
	"mesh",
	"still",
	"retro",
	"pattern",
	"halo",
	"beam",
	"silk",
	"edge",
	"aurora",
];
const MODE_ORDER = [
	...ORDER,
	...FIELD_MODES.filter((mode) => !ORDER.includes(mode)),
];

const THUMB_WIDTH = 128;
const SETTLE_MS = 220;

type Thumbs = Partial<Record<FieldMode, string>>;

const nextIdle = () =>
	new Promise<void>((resolve) => {
		if (typeof window.requestIdleCallback === "function") {
			window.requestIdleCallback(() => resolve(), { timeout: 300 });
		} else {
			window.setTimeout(resolve, 16);
		}
	});

/** The current artwork drawn as every type, so a tile shows what a click gives.
 * Waits for edits to settle, works one tile per idle slot, and does nothing
 * while the picker is off screen. */
function useTypeThumbs(doc: GradientDocument) {
	const target = useRef<HTMLFieldSetElement>(null);
	const [visible, setVisible] = useState(false);
	const [thumbs, setThumbs] = useState<Thumbs>({});
	const latest = useRef(doc);
	latest.current = doc;

	useEffect(() => {
		const element = target.current;
		if (!element) return;
		const observer = new IntersectionObserver(([entry]) =>
			setVisible(entry.isIntersecting),
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	// Motion bakes a new phase into every edit; the tiles don't depend on it.
	const recipe = JSON.stringify({ ...doc.field, phase: 0, speed: 0 });
	const drawn = useRef("");
	useEffect(() => {
		if (!visible || drawn.current === recipe) return;
		let live = true;
		const timer = window.setTimeout(
			async () => {
				for (const mode of MODE_ORDER) {
					await nextIdle();
					const { field } = latest.current;
					if (!live || !field) return;
					let url: string;
					try {
						url = previewDataUrl(
							{
								...latest.current,
								aspectRatio: "16:10",
								grain: 0,
								field: {
									...field,
									mode,
									variant: mode === field.mode ? field.variant : undefined,
									phase: 0,
								},
							},
							THUMB_WIDTH,
						);
					} catch {
						// The palette strip and the name remain without WebGL.
						return;
					}
					setThumbs((current) => ({ ...current, [mode]: url }));
				}
				drawn.current = recipe;
			},
			drawn.current ? SETTLE_MS : 0,
		);
		return () => {
			live = false;
			window.clearTimeout(timer);
		};
	}, [recipe, visible]);

	return { target, thumbs };
}

interface TypePickerProps {
	doc: GradientDocument;
	value: FieldMode;
	onChange: (mode: FieldMode) => void;
}

export function TypePicker({ doc, value, onChange }: TypePickerProps) {
	const name = useId();
	const { target, thumbs } = useTypeThumbs(doc);
	const fallback = `linear-gradient(135deg, ${(doc.field?.palette ?? []).join(", ")})`;

	return (
		<fieldset ref={target} className="gp-types">
			<legend className="gp-panel-title">Gradient type</legend>
			<div className="gp-types__grid">
				{MODE_ORDER.map((mode) => (
					<label key={mode} className="gp-type">
						<input
							type="radio"
							className="sr-only"
							name={name}
							value={mode}
							checked={mode === value}
							onChange={() => onChange(mode)}
						/>
						<span
							className="gp-type__thumb"
							style={{ background: fallback }}
							aria-hidden="true"
						>
							{thumbs[mode] && (
								<img src={thumbs[mode]} alt="" draggable={false} />
							)}
						</span>
						<span className="gp-type__name">{FIELD_MODE_LABELS[mode]}</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}
