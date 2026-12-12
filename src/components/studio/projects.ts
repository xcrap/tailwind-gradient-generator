import { validateDocument } from "../../lib/gradients/model";
import type { GradientDocument } from "../../lib/gradients/types";
import type { GradientVersion } from "./storage";

const validColor = (value: unknown) =>
	typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);

// Stored drafts can be repaired more liberally than imported files. Avoid
// opening unrelated JSON as a default scene or substituting an unknown mode.
export function parseGradient(source: string): GradientDocument | null {
	try {
		const value = JSON.parse(source);
		const doc = validateDocument(value);
		if (!doc) return null;
		if ("field" in value) {
			const field = value.field;
			if (
				!doc.field ||
				field.mode !== doc.field.mode ||
				field.variant !== doc.field.variant ||
				!Array.isArray(field.palette) ||
				field.palette.length !== 6 ||
				!field.palette.every(validColor)
			)
				return null;
		} else if (
			doc.layers.some((layer, index) => {
				const sourceLayer = value.layers[index];
				return (
					layer.type !== sourceLayer.type || !validColor(sourceLayer.color)
				);
			})
		) {
			return null;
		}
		return doc;
	} catch {
		return null;
	}
}

export function groupVersions(versions: GradientVersion[]) {
	const projects = new Map<string, GradientVersion[]>();
	for (const version of versions) {
		const name = version.document.name;
		const existing = projects.get(name);
		if (existing) existing.push(version);
		else projects.set(name, [version]);
	}
	return projects;
}

export function availableName(
	name: string,
	names: Map<string, GradientVersion[]>,
	copy = false,
) {
	const base = name.trim().slice(0, 60) || "Untitled gradient";
	if (!copy && !names.has(base)) return base;
	for (let i = 1; ; i++) {
		const suffix = i === 1 ? " copy" : ` copy ${i}`;
		const candidate = base.slice(0, 60 - suffix.length).trimEnd() + suffix;
		if (!names.has(candidate)) return candidate;
	}
}
