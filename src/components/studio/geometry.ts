const clamp = (n: number, min: number, max: number) =>
	Math.min(max, Math.max(min, n));

/** Keep the hit area in the frame. Use the other end of the axis at an edge. */
export function rotationHandle(
	width: number,
	height: number,
	x: number,
	y: number,
	angle: number,
	radius = 92,
) {
	const cx = (x * width) / 100,
		cy = (y * height) / 100;
	const radians = (angle * Math.PI) / 180;
	const dx = Math.cos(radians),
		dy = Math.sin(radians);
	const mx = Math.min(20, width / 4),
		my = Math.min(20, height / 4);
	function point(sign: number) {
		const left = clamp(cx + dx * radius * sign, mx, width - mx);
		const top = clamp(cy + dy * radius * sign, my, height - my);
		return {
			left,
			top,
			length: Math.hypot(left - cx, top - cy),
			direction: (Math.atan2(top - cy, left - cx) * 180) / Math.PI,
		};
	}
	const front = point(1),
		back = point(-1);
	if (front.length >= 40) return front;
	if (Math.max(front.length, back.length) >= 32)
		return front.length >= back.length ? front : back;
	// Very narrow canvases may have no room on either side of the axis.
	const left = cx < width / 2 ? width - mx : mx;
	const top = cy < height / 2 ? height - my : my;
	return {
		left,
		top,
		length: Math.hypot(left - cx, top - cy),
		direction: (Math.atan2(top - cy, left - cx) * 180) / Math.PI,
	};
}
