import { ChevronRight, Dices } from "lucide-react";
import { useId } from "react";
import {
	FIELD_MODES,
	FIELD_VARIANTS,
	type FieldMode,
	type GradientDocument,
	type GradientField,
	isStaticFieldMode,
} from "@/lib/gradients";
import { RangeField, Segmented } from "./controls";
import { Palette } from "./Palette";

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
	onRemix: () => void;
	onFieldChange: (patch: FieldPatch, transient?: boolean) => void;
	onDocumentChange: (patch: FieldDocumentPatch, transient?: boolean) => void;
	onCommit: () => void;
	onShufflePalette: () => void;
}

export function FieldInspector({
	doc,
	field,
	locks,
	onLocksChange,
	getSnapshot,
	onRemix,
	onFieldChange,
	onDocumentChange,
	onCommit,
	onShufflePalette,
}: FieldInspectorProps) {
	const modeId = useId();
	const nameId = useId();
	const variants = FIELD_VARIANTS[field.mode as keyof typeof FIELD_VARIANTS];
	const staticArtwork = isStaticFieldMode(field.mode);
	const modeOrder = [
		...([
			"glow",
			"plane",
			"flow",
			"mesh",
			"still",
			"retro",
			"pattern",
		] as const),
		...FIELD_MODES.filter(
			(mode) =>
				![
					"glow",
					"plane",
					"flow",
					"mesh",
					"still",
					"retro",
					"pattern",
				].includes(mode),
		),
	];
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

	return (
		<div className="gp-inspector">
			<section className="gp-section">
				<div className="gp-type-choice">
					<label htmlFor={modeId} className="gp-panel-title">
						Gradient type
					</label>
					<select
						id={modeId}
						className="gp-select"
						value={field.mode}
						onChange={(event) => {
							const mode = event.target.value as FieldMode;
							if (mode === field.mode) return;
							onFieldChange({
								mode,
								variant: undefined,
								...(staticArtwork &&
								!isStaticFieldMode(mode) &&
								field.speed === 0
									? { speed: 22 }
									: {}),
							});
						}}
					>
						{modeOrder.map((mode) => (
							<option key={mode} value={mode}>
								{FIELD_MODE_LABELS[mode]}
							</option>
						))}
					</select>
				</div>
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

			<Palette
				doc={doc}
				locks={locks}
				onLocksChange={onLocksChange}
				onChange={(palette, transient) => onFieldChange({ palette }, transient)}
				onCommit={onCommit}
				onShuffle={onShufflePalette}
				onRemix={onRemix}
				getSnapshot={getSnapshot}
			/>

			<section className="gp-section" aria-labelledby="gp-shape-title">
				<h2 id="gp-shape-title" className="gp-overline">
					{staticArtwork || ["flow", "mesh"].includes(field.mode)
						? "Composition"
						: "Light"}
				</h2>
				<div className="gp-ranges">
					<RangeField
						label="Angle"
						value={field.angle}
						min={-180}
						max={180}
						unit="°"
						onChange={range("angle")}
						onCommit={onCommit}
					/>
					<div className="gp-grid-2">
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
					<RangeField
						label="Diffusion"
						value={field.softness}
						min={0}
						max={100}
						onChange={range("softness")}
						onCommit={onCommit}
					/>
					{!(field.mode === "still" && field.variant === "conic") && (
						<RangeField
							label={
								["retro", "pattern"].includes(field.mode) ? "Scale" : "Spread"
							}
							value={field.spread}
							min={0}
							max={100}
							onChange={range("spread")}
							onCommit={onCommit}
						/>
					)}
					{field.mode !== "still" && (
						<RangeField
							label={field.mode === "flow" ? "Distortion" : "Curve"}
							value={field.curve}
							min={0}
							max={100}
							onChange={range("curve")}
							onCommit={onCommit}
						/>
					)}
					{field.mode !== "still" &&
						(field.mode !== "pattern" || field.variant === "dots") && (
							<RangeField
								label={
									field.mode === "retro"
										? "Bands"
										: field.mode === "pattern"
											? "Dot size"
											: "Detail"
								}
								value={field.detail}
								min={0}
								max={100}
								onChange={range("detail")}
								onCommit={onCommit}
							/>
						)}
				</div>
			</section>

			<section className="gp-section" aria-labelledby="gp-finish-title">
				<h2 id="gp-finish-title" className="gp-overline">
					{staticArtwork ? "Finish" : "Motion & finish"}
				</h2>
				<div className="gp-ranges">
					{!staticArtwork && (
						<RangeField
							label="Motion"
							value={field.speed}
							min={0}
							max={100}
							onChange={range("speed")}
							onCommit={onCommit}
						/>
					)}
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

			<details className="gp-section gp-more">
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
