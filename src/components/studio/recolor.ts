import type { GradientDocument } from "../../lib/gradients/types";

/** The same composition in another palette. Layered scenes stay as they are. */
export const recolor = (
	doc: GradientDocument,
	palette: string[] | null,
): GradientDocument =>
	palette && doc.field
		? { ...doc, background: palette[0], field: { ...doc.field, palette } }
		: doc;
