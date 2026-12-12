import { type RefObject, useEffect, useState } from "react";

export function useCanvasSize(ref: RefObject<HTMLElement | null>) {
	const [size, setSize] = useState({ width: 1, height: 1 });
	useEffect(() => {
		const wrapper = ref.current;
		if (!wrapper) return;
		const observer = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			setSize({ width, height });
		});
		observer.observe(wrapper);
		return () => observer.disconnect();
	}, [ref]);
	return size;
}
