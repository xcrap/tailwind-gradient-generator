export const LAYER_TYPES = [
	"beam",
	"radial",
	"linear",
	"ring",
	"aurora",
] as const;
export type LayerType = (typeof LAYER_TYPES)[number];
export const BLEND_MODES = [
	"normal",
	"screen",
	"multiply",
	"overlay",
	"soft-light",
	"color-dodge",
	"lighten",
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];
export const ASPECT_RATIOS = [
	"16:10",
	"16:9",
	"1:1",
	"4:5",
	"9:16",
	"21:9",
] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];
export const FIELD_MODES = [
	"beam",
	"mesh",
	"aurora",
	"halo",
	"edge",
	"silk",
	"flow",
	"still",
	"retro",
	"pattern",
	"glow",
	"plane",
] as const;
export type FieldMode = (typeof FIELD_MODES)[number];
export const FIELD_VARIANTS = {
	still: ["linear", "radial", "conic"],
	retro: ["waves", "arches", "sunburst"],
	pattern: ["checker", "dots", "stripes"],
	glow: ["orb", "crescent", "eclipse", "arc"],
	plane: ["fold", "threshold", "opening"],
} as const;
export type FieldVariant =
	(typeof FIELD_VARIANTS)[keyof typeof FIELD_VARIANTS][number];
export function isStaticFieldMode(mode: FieldMode): boolean {
	return mode === "still" || mode === "retro" || mode === "pattern";
}
export interface GradientField {
	/** Renderer revision. Absent means the original look, so work saved before
	 * smooth colour and film grain existed keeps rendering as it was approved. */
	look?: 2;
	mode: FieldMode;
	variant?: FieldVariant;
	palette: string[];
	angle: number;
	x: number;
	y: number;
	softness: number;
	spread: number;
	curve: number;
	detail: number;
	speed: number;
	seed: number;
	phase: number;
}
export interface GradientLayer {
	id: string;
	name: string;
	type: LayerType;
	color: string;
	color2: string;
	x: number;
	y: number;
	width: number;
	height: number;
	rotation: number;
	opacity: number;
	blur: number;
	blendMode: BlendMode;
	visible: boolean;
}
export interface GradientDocument {
	version: 1;
	name: string;
	background: string;
	grain: number;
	aspectRatio: AspectRatio;
	layers: GradientLayer[];
	field?: GradientField;
}
export interface GradientPreset {
	id: string;
	name: string;
	category: string;
	description: string;
	document: GradientDocument;
}
export type CodeFormat = "css" | "tailwind" | "svg" | "html" | "react" | "json";
export type ImageFormat = "webp" | "png";
export type ExportFormat = CodeFormat | ImageFormat | "mp4";

/** Text set over the artwork, with a tint between the two. */
export interface Headline {
	text: string;
	ink: "light" | "dark";
	align: "left" | "center" | "right";
	/** Vertical position and tint strength, both 0 to 100. */
	y: number;
	opacity: number;
}
