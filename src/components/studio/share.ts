import { createLayer } from "../../lib/gradients/model";
import type {
	GradientDocument,
	GradientField,
} from "../../lib/gradients/types";
import { parseGradient } from "./projects";

/**
 * A document travels in the URL fragment, which browsers never send to a
 * server. Moving gradients use readable parameters (about 250 characters);
 * layered scenes carry their JSON. Nothing is compressed, so a short link
 * cannot expand into a large document.
 */
export const MAX_SHARE_LENGTH = 16_000;
const VERSION = "1";
const NUMBERS = [
	"angle",
	"x",
	"y",
	"softness",
	"spread",
	"curve",
	"detail",
	"speed",
	"seed",
	"phase",
] as const satisfies readonly (keyof GradientField)[];

export type ShareResult =
	| { status: "none" | "invalid" }
	| { status: "ok"; doc: GradientDocument };

const round = (value: number, places: number) =>
	String(Number(value.toFixed(places)));

// Names come from strangers. Drop characters that could reorder nearby text.
const cleanName = (name: string) =>
	name.replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ").replace(/\s+/g, " ");

function toBase64Url(text: string) {
	let binary = "";
	for (const byte of new TextEncoder().encode(text))
		binary += String.fromCharCode(byte);
	return btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

function fromBase64Url(value: string) {
	const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
	return new TextDecoder("utf-8", { fatal: true }).decode(
		Uint8Array.from(binary, (char) => char.charCodeAt(0)),
	);
}

/** Returns a fragment without its `#`, or null if the project is too large. */
export function encodeShare(doc: GradientDocument): string | null {
	const params = new URLSearchParams({ g: VERSION });
	if (doc.field) {
		const { field } = doc;
		params.set("name", doc.name);
		params.set("mode", field.mode);
		if (field.variant) params.set("variant", field.variant);
		// Without it a link would open in the original, coarser look.
		if (field.look) params.set("look", String(field.look));
		params.set("colors", field.palette.map((hex) => hex.slice(1)).join("-"));
		params.set("ratio", doc.aspectRatio.replace(":", "x"));
		params.set("grain", round(doc.grain, 2));
		for (const key of NUMBERS)
			params.set(key, round(field[key], key === "phase" ? 3 : 2));
	} else {
		params.set("layers", toBase64Url(JSON.stringify(doc)));
	}
	const fragment = params.toString();
	return fragment.length > MAX_SHARE_LENGTH ? null : fragment;
}

/** Decode a fragment from an untrusted link through the import validator. */
export function decodeShare(hash: string): ShareResult {
	const fragment = hash.replace(/^#/, "");
	if (!/^g=/.test(fragment)) return { status: "none" };
	if (fragment.length > MAX_SHARE_LENGTH) return { status: "invalid" };
	const params = new URLSearchParams(fragment);
	if (params.get("g") !== VERSION) return { status: "invalid" };
	let source: string;
	try {
		const layers = params.get("layers");
		source = layers === null ? fieldSource(params) : fromBase64Url(layers);
	} catch {
		return { status: "invalid" };
	}
	const doc = parseGradient(source);
	return doc
		? { status: "ok", doc: { ...doc, name: cleanName(doc.name) } }
		: { status: "invalid" };
}

function fieldSource(params: URLSearchParams) {
	const palette = (params.get("colors") ?? "")
		.split("-")
		.map((hex) => `#${hex}`);
	const number = (key: string) => {
		const value = params.get(key)?.trim();
		return value ? Number(value) : undefined;
	};
	return JSON.stringify({
		version: 1,
		name: params.get("name") ?? "",
		background: palette[0],
		grain: number("grain"),
		aspectRatio: params.get("ratio")?.replace("x", ":"),
		// Every document needs a layer. Fields never draw it.
		layers: [
			{
				...createLayer("radial", "legacy-preview"),
				color: palette[2],
				color2: palette[4],
			},
		],
		field: {
			mode: params.get("mode"),
			variant: params.get("variant") ?? undefined,
			look: number("look"),
			palette,
			...Object.fromEntries(NUMBERS.map((key) => [key, number(key)])),
		},
	});
}
