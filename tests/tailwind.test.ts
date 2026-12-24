import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "tailwindcss";
import {
	exportCode,
	exportFileName,
	type GradientDocument,
	PRESETS,
	tailwindName,
} from "../src/lib/gradients/index";

const COBALT = PRESETS.find((p) => p.id === "cobalt-veil")
	?.document as GradientDocument;

// Compile the export with Tailwind itself instead of matching strings.
async function build(code: string, classes: string[]) {
	const { build } = await compile(
		`@theme { --color-red-500: red; --breakpoint-md: 48rem; }\n@tailwind utilities;\n${code}`,
	);
	const css = build(classes);
	const order = [...css.matchAll(/^\s*\.([\w\\/-]+) \{/gm)].map((m) =>
		m[1].replaceAll("\\", ""),
	);
	return { css, order };
}

test("Tailwind output is a utility that built-in utilities can adjust", async () => {
	const code = exportCode(COBALT, "tailwind", "linked");
	const { css, order } = await build(code, [
		"bg-cobalt-veil",
		"md:bg-cobalt-veil",
		"text-cobalt-veil-6",
		"bg-contain",
		"bg-left",
		"bg-red-500",
		"aspect-16/10",
	]);
	assert.match(css, /background-image: url\("\.\/cobalt-veil\.(png|webp)"\)/);
	assert.match(css, /@media \(width >= 48rem\)/);
	for (const name of ["bg-red-500", "bg-contain", "bg-left"])
		assert.ok(order.indexOf(name) > order.indexOf("bg-cobalt-veil"), name);
	// Only the colours in use reach the stylesheet.
	const last = COBALT.field?.palette[5];
	assert.ok(css.includes(`--color-cobalt-veil-6: ${last}`));
	assert.doesNotMatch(css, /--color-cobalt-veil-2/);
	assert.equal(exportFileName(COBALT, "tailwind"), "cobalt-veil.tailwind.css");
});

test("Still gradients follow the theme palette", async () => {
	const doc = PRESETS.find((p) => p.document.field?.mode === "still")?.document;
	assert.ok(doc?.field);
	const name = tailwindName(doc);
	const { css } = await build(exportCode(doc, "tailwind", "native"), [
		`bg-${name}`,
	]);
	for (const [i, color] of doc.field.palette.entries()) {
		assert.ok(css.includes(`--color-${name}-${i + 1}: ${color}`));
		assert.ok(css.includes(`var(--color-${name}-${i + 1})`));
	}
});

test("any project name gives a valid utility that leaves built-ins alone", async () => {
	const named = (name: string): GradientDocument => ({
		...COBALT,
		name,
	});
	for (const name of ["Cover", "Red 500", "Black", "Linear to r", "Top left"])
		assert.match(tailwindName(named(name)), /-gradient$/, name);
	assert.equal(tailwindName(named("Radial dusk")), "radial-dusk");
	for (const name of ["Cover", "2024 look", "*/ } <b>", "日本", "Café #32"]) {
		const doc = named(name);
		const utility = `bg-${tailwindName(doc)}`;
		const code = exportCode(doc, "tailwind", "linked");
		const { order } = await build(code, [utility]);
		assert.deepEqual(order, [utility], name);
	}
});

test("layered projects compile without a palette", async () => {
	const doc = { ...COBALT, field: undefined };
	const code = exportCode(doc, "tailwind");
	assert.doesNotMatch(code, /@theme/);
	const { css } = await build(code, ["bg-cobalt-veil"]);
	assert.match(css, /background-image: url\("data:image\/svg\+xml,/);
});
