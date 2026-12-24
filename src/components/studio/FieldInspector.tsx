import { ChevronRight, Dices } from "lucide-react";
import { useId, useState } from "react";
import {
	FIELD_VARIANTS,
	type GradientDocument,
	type GradientField,
	isStaticFieldMode,
} from "@/lib/gradients";
import { RangeField, Segmented } from "./controls";
import { Palette } from "./Palette";
import { TypePicker } from "./TypePicker";

export type FieldPatch = Partial<GradientField>;
export type FieldDocumentPatch = Partial<
	Pick<GradientDocument, "name" | "grain" | "aspectRatio">
>;

interface FieldInspectorProps {
	doc: GradientDocument;
	field: GradientField;
	locks: boolean[];
	onLocksChange: (locks: boolean[]) => void;
	getSnapshot: () => GradientDocument;
	onFieldChange: (patch: FieldPatch, transient?: boolean) => void;
	onDocumentChange: (patch: FieldDocumentPatch, transient?: boolean) => void;
	onCommit: () => void;
}

export function FieldInspector({
	doc,
	field,
	locks,
	onLocksChange,
	getSnapshot,
	onFieldChange,
	onDocumentChange,
	onCommit,
}: FieldInspectorProps) {
	const nameId = useId();
	const variants = FIELD_VARIANTS[field.mode as keyof typeof FIELD_VARIANTS];
	const staticArtwork = isStaticFieldMode(field.mode);
	const range =
		<
			K extends
				| "angle"
				| "x"
				| "y"
				| "softness"
				| "spread"
				| "curve"
				| "detail"
				| "speed"
				| "seed",
		>(
			key: K,
		) =>
		(value: number, transient: boolean) =>
			onFieldChange({ [key]: value } as FieldPatch, transient);

	const spreadLabel =
		field.mode === "retro" || field.mode === "pattern" ? "Scale" : "Spread";
	const curveLabel = field.mode === "flow" ? "Distortion" : "Curve";
	const detailLabel =
		field.mode === "retro"
			? "Bands"
			: field.mode === "pattern"
				? "Dot size"
				: "Detail";
	const hasSpread = !(field.mode === "still" && field.variant === "conic");
	const hasCurve = field.mode !== "still";
	const hasDetail =
		hasCurve && (field.mode !== "pattern" || field.variant === "dots");

	// Phones show one tool at a time below the artwork. See phone.css.
	const tools: [id: string, label: string][] = [
		["colour", "Colour"],
		["type", "Type"],
		["angle", "Angle"],
		["position", "Position"],
		["softness", "Diffusion"],
		...(hasSpread ? [["spread", spreadLabel] as [string, string]] : []),
		...(hasCurve ? [["curve", curveLabel] as [string, string]] : []),
		...(hasDetail ? [["detail", detailLabel] as [string, string]] : []),
		...(staticArtwork ? [] : [["speed", "Motion"] as [string, string]]),
		["grain", "Grain"],
		["more", "More"],
	];
	const [chosen, setTool] = useState("colour");
	const tool = tools.some(([id]) => id === chosen) ? chosen : "colour";
	const only = (id: string) => ({
		"data-tool": id,
		"data-on": tool === id ? "" : undefined,
	});

	return (
		<div className="gp-inspector">
			<fieldset className="gp-tools" aria-label="Adjustment">
				{tools.map(([id, label]) => (
					<button
						key={id}
						type="button"
						aria-pressed={tool === id}
						onClick={(event) => {
							setTool(id);
							event.currentTarget.scrollIntoView({
								inline: "center",
								block: "nearest",
							});
						}}
					>
						{label}
					</button>
				))}
			</fieldset>
			<section className="gp-section" {...only("type")}>
				<TypePicker
					doc={doc}
					value={field.mode}
					onChange={(mode) =>
						onFieldChange({
							mode,
							variant: undefined,
							...(staticArtwork && !isStaticFieldMode(mode) && field.speed === 0
								? { speed: 22 }
								: {}),
						})
					}
				/>
				{variants && (
					<Segmented
						label="Style"
						hideLabel
						value={field.variant ?? variants[0]}
						options={variants.map((value) => ({
							value,
							label: value[0].toUpperCase() + value.slice(1),
						}))}
						onChange={(variant) => onFieldChange({ variant })}
					/>
				)}
			</section>

			<div {...only("colour")}>
				<Palette
					doc={doc}
					locks={locks}
					onLocksChange={onLocksChange}
					onChange={(palette, transient) =>
						onFieldChange({ palette }, transient)
					}
					onCommit={onCommit}
					getSnapshot={getSnapshot}
				/>
			</div>

			<section className="gp-section" aria-labelledby="gp-shape-title">
				<h2 id="gp-shape-title" className="gp-overline">
					{staticArtwork || ["flow", "mesh"].includes(field.mode)
						? "Composition"
						: "Light"}
				</h2>
				<div className="gp-ranges">
					<div {...only("angle")}>
						<RangeField
							label="Angle"
							value={field.angle}
							min={-180}
							max={180}
							unit="°"
							onChange={range("angle")}
							onCommit={onCommit}
						/>
					</div>
					<div className="gp-grid-2" {...only("position")}>
						<RangeField
							label="Position X"
							value={field.x}
							min={0}
							max={100}
							unit="%"
							onChange={range("x")}
							onCommit={onCommit}
						/>
						<RangeField
							label="Position Y"
							value={field.y}
							min={0}
							max={100}
							unit="%"
							onChange={range("y")}
							onCommit={onCommit}
						/>
					</div>
					<div {...only("softness")}>
						<RangeField
							label="Diffusion"
							value={field.softness}
							min={0}
							max={100}
							onChange={range("softness")}
							onCommit={onCommit}
						/>
					</div>
					{hasSpread && (
						<div {...only("spread")}>
							<RangeField
								label={spreadLabel}
								value={field.spread}
								min={0}
								max={100}
								onChange={range("spread")}
								onCommit={onCommit}
							/>
						</div>
					)}
					{hasCurve && (
						<div {...only("curve")}>
							<RangeField
								label={curveLabel}
								value={field.curve}
								min={0}
								max={100}
								onChange={range("curve")}
								onCommit={onCommit}
							/>
						</div>
					)}
					{hasDetail && (
						<div {...only("detail")}>
							<RangeField
								label={detailLabel}
								value={field.detail}
								min={0}
								max={100}
								onChange={range("detail")}
								onCommit={onCommit}
							/>
						</div>
					)}
				</div>
			</section>

			<section className="gp-section" aria-labelledby="gp-finish-title">
				<h2 id="gp-finish-title" className="gp-overline">
					{staticArtwork ? "Finish" : "Motion & finish"}
				</h2>
				<div className={`gp-ranges ${staticArtwork ? "" : "gp-ranges--pair"}`}>
					{!staticArtwork && (
						<div {...only("speed")}>
							<RangeField
								label="Motion"
								value={field.speed}
								min={0}
								max={100}
								onChange={range("speed")}
								onCommit={onCommit}
							/>
						</div>
					)}
					<div {...only("grain")}>
						<RangeField
							label="Grain"
							value={doc.grain}
							min={0}
							max={100}
							onChange={(grain, transient) =>
								onDocumentChange({ grain }, transient)
							}
							onCommit={onCommit}
						/>
					</div>
				</div>
				{field.look !== 2 && !["glow", "plane"].includes(field.mode) && (
					<>
						<p className="gp-note">
							Saved with the original look. The new look has smoother colour and
							film grain.
						</p>
						<button
							type="button"
							className="gp-button"
							onClick={() => onFieldChange({ look: 2 })}
						>
							Use the new look
						</button>
					</>
				)}
				{staticArtwork && (
					<p className="gp-note">
						A still composition, in the editor and in every export.
					</p>
				)}
			</section>

			<details
				className="gp-section gp-more"
				open={tool === "more" || undefined}
				{...only("more")}
			>
				<summary>
					<ChevronRight size={14} aria-hidden="true" />
					<span className="gp-overline">More settings</span>
				</summary>
				<div className="gp-more__body">
					<div className="gp-field">
						<label htmlFor={nameId} className="gp-label">
							Artwork name
						</label>
						<input
							id={nameId}
							className="gp-input"
							value={doc.name}
							maxLength={60}
							onChange={(event) =>
								onDocumentChange({ name: event.target.value }, true)
							}
							onBlur={onCommit}
						/>
					</div>

					<div className="gp-seed">
						<RangeField
							label="Seed"
							value={field.seed}
							min={0}
							max={1000}
							onChange={range("seed")}
							onCommit={onCommit}
						/>
						<button
							type="button"
							className="gp-button"
							onClick={() =>
								onFieldChange({ seed: Math.floor(Math.random() * 1001) })
							}
						>
							<Dices size={15} aria-hidden="true" />
							New seed
						</button>
					</div>
				</div>
			</details>
		</div>
	);
}
