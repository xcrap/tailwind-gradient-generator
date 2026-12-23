import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	createFieldRenderer,
	type FieldRenderer,
	fallbackGradient,
	type GradientDocument,
	type GradientField,
	isStaticFieldMode,
} from "@/lib/gradients";
import { stillCss } from "@/lib/gradients/still";
import { rotationHandle } from "./geometry";
import { useCanvasSize } from "./useCanvasSize";

interface Props {
	doc: GradientDocument;
	playing: boolean;
	showHandles: boolean;
	overlay: ReactNode;
	onChange: (patch: Partial<GradientField>, transient?: boolean) => void;
	onCommit: () => void;
	onTime: (phase: number) => void;
}

// Soft light looks the same with fewer pixels, and large screens have a lot of them.
const MAX_PIXELS = 3_200_000;

const clamp = (v: number, min: number, max: number) =>
	Math.min(max, Math.max(min, v));

function fallbackStyle(doc: GradientDocument): CSSProperties {
	const f = doc.field;
	if (f.mode === "still") {
		const { variables, backgroundImage } = stillCss(doc);
		return { ...variables, backgroundImage };
	}
	return { backgroundImage: fallbackGradient(f) };
}

export function FieldCanvas({
	doc,
	playing,
	showHandles,
	overlay,
	onChange,
	onCommit,
	onTime,
}: Props) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const wrapperRef = useRef<HTMLDivElement>(null);
	const renderer = useRef<FieldRenderer | null>(null);
	const [error, setError] = useState(false);
	const size = useCanvasSize(wrapperRef);
	const [drag, setDrag] = useState<"move" | "rotate" | null>(null);
	const offset = useRef(0);
	const field = doc.field;
	const animating =
		playing && !error && !isStaticFieldMode(field.mode) && field.speed > 0;
	const phase = useRef(field.phase);
	const mode = useRef(field.mode);
	// A document edit carries its own phase. Resizes and modal pauses keep the clock.
	useLayoutEffect(() => {
		phase.current = field.phase;
		mode.current = field.mode;
		onTime(field.phase);
	}, [field, onTime]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const create = () => {
			try {
				renderer.current = createFieldRenderer(canvas, mode.current);
				setError(false);
			} catch {
				setError(true);
			}
		};
		const lost = (event: Event) => {
			event.preventDefault();
			renderer.current = null;
			setError(true);
		};
		create();
		canvas.addEventListener("webglcontextlost", lost);
		canvas.addEventListener("webglcontextrestored", create);
		return () => {
			renderer.current?.dispose();
			renderer.current = null;
			canvas.removeEventListener("webglcontextlost", lost);
			canvas.removeEventListener("webglcontextrestored", create);
		};
	}, []);
	useEffect(() => {
		if (error) return;
		let raf = 0,
			last = 0;
		const draw = (now: number) => {
			if (last && animating && !document.hidden)
				phase.current +=
					Math.min((now - last) / 1000, 0.1) * (field.speed / 100) * 0.65;
			last = now;
			const dpr = Math.min(
				window.devicePixelRatio || 1,
				1.5,
				Math.sqrt(MAX_PIXELS / Math.max(1, size.width * size.height)),
			);
			try {
				renderer.current?.render(
					doc,
					phase.current,
					size.width * dpr,
					size.height * dpr,
				);
			} catch {
				setError(true);
				return;
			}
			onTime(phase.current);
			if (animating) raf = requestAnimationFrame(draw);
		};
		raf = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(raf);
	}, [doc, field, animating, size, error, onTime]);

	const knob = rotationHandle(
		size.width,
		size.height,
		field.x,
		field.y,
		field.angle,
	);
	function pointerAngle(event: PointerEvent<HTMLButtonElement>, rect: DOMRect) {
		return (
			(Math.atan2(
				event.clientY - rect.top - (rect.height * field.y) / 100,
				event.clientX - rect.left - (rect.width * field.x) / 100,
			) *
				180) /
			Math.PI
		);
	}
	const start = (
		event: PointerEvent<HTMLButtonElement>,
		kind: "move" | "rotate",
	) => {
		if (event.button !== 0 || !event.isPrimary) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		event.currentTarget.focus({ preventScroll: true });
		if (kind === "rotate")
			offset.current =
				field.angle -
				pointerAngle(event, wrapperRef.current.getBoundingClientRect());
		setDrag(kind);
	};
	const end = (event: PointerEvent<HTMLButtonElement>) => {
		if (event.currentTarget.hasPointerCapture(event.pointerId))
			event.currentTarget.releasePointerCapture(event.pointerId);
		setDrag(null);
		onCommit();
	};
	const move = (event: PointerEvent<HTMLButtonElement>) => {
		if (!drag || !event.isPrimary) return;
		const rect = wrapperRef.current?.getBoundingClientRect();
		if (!rect?.width || !rect.height) return;
		if (drag === "move")
			onChange(
				{
					x: clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100),
					y: clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100),
				},
				true,
			);
		else {
			const angle = Math.round(pointerAngle(event, rect) + offset.current);
			onChange({ angle: ((angle + 540) % 360) - 180 }, true);
		}
	};
	const nudge = (
		event: KeyboardEvent<HTMLButtonElement>,
		kind: "move" | "rotate",
	) => {
		if (
			!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
		)
			return;
		event.preventDefault();
		const sign = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1;
		const step = (event.shiftKey ? 5 : 1) * sign;
		if (kind === "rotate")
			onChange({ angle: clamp(field.angle + step, -180, 180) }, true);
		else if (["ArrowLeft", "ArrowRight"].includes(event.key))
			onChange({ x: clamp(field.x + step, 0, 100) }, true);
		else onChange({ y: clamp(field.y + step, 0, 100) }, true);
	};
	const actions = {
		onPointerMove: move,
		onPointerUp: end,
		onPointerCancel: end,
		onLostPointerCapture: () => {
			setDrag(null);
			onCommit();
		},
		onKeyUp: onCommit,
		onBlur: onCommit,
	};
	return (
		<>
			<div
				ref={wrapperRef}
				className="gp-field-canvas"
				data-dragging={drag || undefined}
			>
				<canvas
					ref={canvasRef}
					className="gp-field-art"
					role="img"
					aria-hidden={error}
					aria-label={
						doc.name +
						", " +
						(animating ? "moving" : "still") +
						" gradient artwork"
					}
				>
					A softly rendered gradient. Use the inspector to adjust colours and
					shape.
				</canvas>
				{error && (
					<div
						role="img"
						className="gp-field-art"
						style={fallbackStyle(doc)}
						aria-label={`${doc.name} approximate palette preview`}
					/>
				)}
				{overlay}
				{showHandles && (
					<div
						className="gp-field-handles"
						style={
							{
								"--field-x": `${field.x}%`,
								"--field-y": `${field.y}%`,
								"--field-angle": `${knob.direction}deg`,
							} as CSSProperties
						}
					>
						<span
							className="gp-field-guide"
							aria-hidden="true"
							style={{ width: knob.length }}
						/>
						<button
							type="button"
							className="gp-field-handle gp-field-handle--position"
							aria-label="Position light. Arrow keys move, Shift for larger steps."
							{...actions}
							onPointerDown={(e) => start(e, "move")}
							onKeyDown={(e) => nudge(e, "move")}
						/>
						<button
							type="button"
							className="gp-field-handle gp-field-handle--angle"
							style={{ left: knob.left, top: knob.top }}
							aria-label={`Rotate light. ${field.angle} degrees. Arrow keys rotate.`}
							{...actions}
							onPointerDown={(e) => start(e, "rotate")}
							onKeyDown={(e) => nudge(e, "rotate")}
						/>
					</div>
				)}
			</div>
			{error && (
				<p className="gp-render-note" role="status">
					Approximate palette. WebGL unavailable.
				</p>
			)}
		</>
	);
}
