import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type GradientDocument,
	type GradientLayer,
	getDimensions,
	svgDataUrl,
} from "@/lib/gradients";
import { rotationHandle } from "./geometry";
import { useCanvasSize } from "./useCanvasSize";

interface CanvasProps {
	doc: GradientDocument;
	activeId: string | null;
	showHandles: boolean;
	overlay: ReactNode;
	onSelect: (id: string) => void;
	onLayerChange: (
		id: string,
		patch: Partial<GradientLayer>,
		transient: boolean,
	) => void;
	onCommit: () => void;
}

const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, value));

function pointerAngle(
	event: PointerEvent,
	layer: GradientLayer,
	rect: DOMRect,
) {
	const cx = rect.left + (layer.x / 100) * rect.width;
	const cy = rect.top + (layer.y / 100) * rect.height;
	return (Math.atan2(event.clientY - cy, event.clientX - cx) * 180) / Math.PI;
}

function wrapAngle(angle: number) {
	let a = Math.round(angle);
	while (a > 180) a -= 360;
	while (a < -180) a += 360;
	return a;
}

export function Canvas({
	doc,
	activeId,
	showHandles,
	overlay,
	onSelect,
	onLayerChange,
	onCommit,
}: CanvasProps) {
	const boardRef = useRef<HTMLDivElement>(null);
	const size = useCanvasSize(boardRef);
	const angleOffset = useRef(0);
	const [dragging, setDragging] = useState<string | null>(null);
	const { width, height } = getDimensions(doc.aspectRatio);
	const lastGood = useRef("");
	const src = useMemo(() => {
		try {
			lastGood.current = svgDataUrl(doc);
		} catch {
			// Keep showing the last valid render while an edit is mid-way.
		}
		return lastGood.current;
	}, [doc]);

	const pointToPercent = (event: PointerEvent) => {
		const rect = boardRef.current?.getBoundingClientRect();
		if (!rect || rect.width === 0 || rect.height === 0) return null;
		return {
			x: clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100),
			y: clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100),
			rect,
		};
	};

	const startDrag = (
		event: PointerEvent<HTMLElement>,
		layerId: string,
		mode: "move" | "rotate" = "move",
	) => {
		if (event.button !== 0 || !event.isPrimary) return;
		if (mode === "rotate" && activeLayer && boardRef.current)
			angleOffset.current =
				activeLayer.rotation -
				pointerAngle(
					event,
					activeLayer,
					boardRef.current.getBoundingClientRect(),
				);
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		event.currentTarget.focus({ preventScroll: true });
		onSelect(layerId);
		setDragging(mode === "move" ? layerId : `${layerId}:rotate`);
	};

	const endDrag = (event: PointerEvent<HTMLElement>) => {
		if (!dragging) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		setDragging(null);
		onCommit();
	};

	const moveLayer = (
		event: PointerEvent<HTMLElement>,
		layer: GradientLayer,
	) => {
		if (dragging !== layer.id) return;
		const point = pointToPercent(event);
		if (!point) return;
		onLayerChange(
			layer.id,
			{ x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 },
			true,
		);
	};

	const rotateLayer = (
		event: PointerEvent<HTMLElement>,
		layer: GradientLayer,
	) => {
		if (dragging !== `${layer.id}:rotate`) return;
		const point = pointToPercent(event);
		if (!point) return;
		const angle = pointerAngle(event, layer, point.rect) + angleOffset.current;
		onLayerChange(layer.id, { rotation: wrapAngle(angle) }, true);
	};

	const nudge = (event: KeyboardEvent, layer: GradientLayer) => {
		const step = event.shiftKey ? 5 : 1;
		const moves: Record<string, [number, number]> = {
			ArrowLeft: [-step, 0],
			ArrowRight: [step, 0],
			ArrowUp: [0, -step],
			ArrowDown: [0, step],
		};
		const move = moves[event.key];
		if (!move) return;
		event.preventDefault();
		onLayerChange(
			layer.id,
			{
				x: clamp(Math.round(layer.x + move[0]), 0, 100),
				y: clamp(Math.round(layer.y + move[1]), 0, 100),
			},
			true,
		);
	};

	const spin = (event: KeyboardEvent, layer: GradientLayer) => {
		const step = event.shiftKey ? 15 : 1;
		const delta =
			event.key === "ArrowLeft" || event.key === "ArrowDown"
				? -step
				: event.key === "ArrowRight" || event.key === "ArrowUp"
					? step
					: 0;
		if (!delta) return;
		event.preventDefault();
		onLayerChange(
			layer.id,
			{ rotation: wrapAngle(layer.rotation + delta) },
			true,
		);
	};

	const activeLayer = doc.layers.find((layer) => layer.id === activeId);
	const knob =
		activeLayer &&
		rotationHandle(
			size.width,
			size.height,
			activeLayer.x,
			activeLayer.y,
			activeLayer.rotation,
			56,
		);

	return (
		<div className="gp-stage">
			<div
				ref={boardRef}
				className="gp-board"
				style={{ "--ratio": `${width / height}` } as CSSProperties}
				data-dragging={dragging ? "" : undefined}
			>
				<img
					className="gp-board__art"
					src={src}
					alt={`${doc.name} gradient artwork`}
					draggable={false}
				/>

				{overlay}

				{showHandles && (
					<div className="gp-handles">
						{doc.layers.map((layer) =>
							layer.visible ? (
								<button
									key={layer.id}
									type="button"
									className="gp-handle"
									data-active={layer.id === activeId ? "" : undefined}
									style={
										{
											left: `${layer.x}%`,
											top: `${layer.y}%`,
											"--swatch": layer.color,
										} as CSSProperties
									}
									aria-label={`Move ${layer.name}. ${Math.round(layer.x)}% across, ${Math.round(layer.y)}% down. Arrow keys nudge, Shift for larger steps.`}
									aria-pressed={layer.id === activeId}
									onClick={() => onSelect(layer.id)}
									onPointerDown={(event) => startDrag(event, layer.id)}
									onPointerMove={(event) => moveLayer(event, layer)}
									onPointerUp={endDrag}
									onPointerCancel={endDrag}
									onLostPointerCapture={() => {
										if (dragging === layer.id) {
											setDragging(null);
											onCommit();
										}
									}}
									onKeyDown={(event) => nudge(event, layer)}
									onKeyUp={onCommit}
									onBlur={onCommit}
								>
									<span className="gp-handle__dot" />
								</button>
							) : null,
						)}

						{activeLayer?.visible && knob && (
							<>
								<span
									className="gp-rotor-arm"
									aria-hidden="true"
									style={
										{
											left: `${activeLayer.x}%`,
											top: `${activeLayer.y}%`,
											width: knob.length,
											transform: `rotate(${knob.direction}deg)`,
										} as CSSProperties
									}
								/>
								<button
									type="button"
									className="gp-rotor"
									style={{ left: knob.left, top: knob.top }}
									aria-label={`Rotate ${activeLayer.name}. ${activeLayer.rotation} degrees. Arrow keys rotate, Shift for 15 degree steps.`}
									onPointerDown={(event) =>
										startDrag(event, activeLayer.id, "rotate")
									}
									onPointerMove={(event) => rotateLayer(event, activeLayer)}
									onPointerUp={endDrag}
									onPointerCancel={endDrag}
									onLostPointerCapture={() => {
										setDragging(null);
										onCommit();
									}}
									onKeyDown={(event) => spin(event, activeLayer)}
									onKeyUp={onCommit}
									onBlur={onCommit}
								/>
							</>
						)}
					</div>
				)}
			</div>
		</div>
	);
}
