// iPhones ignore "user-scalable=no", so a pinch or a double tap zooms the page and the
// controls slide out of reach. Block those gestures by hand, and if the page ends up
// zoomed anyway, snap it back.
export function blockZoom() {
	const stop = (e: Event) => e.preventDefault();
	const opts = { passive: false } as const;
	// Safari's own pinch events
	for (const t of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(t, stop, opts);
	// form fields and buttons need the browser's normal tap handling (buttons already
	// have touch-action: manipulation, which turns off double-tap zoom on them)
	const field = (e: Event) => (e.target as HTMLElement | null)?.closest?.("input, textarea, select, label, a, form, button") != null;
	// no browser gestures elsewhere: the game handles every touch itself (pointer events
	// still arrive)
	document.addEventListener("touchstart", (e) => { if (!field(e)) e.preventDefault(); }, opts);
	document.addEventListener("touchmove", (e) => { if (e.touches.length > 1 || !field(e)) e.preventDefault(); }, opts);
	// a quick second tap would zoom
	let lastEnd = 0;
	document.addEventListener("touchend", (e) => {
		const now = e.timeStamp;
		if (now - lastEnd < 350 && !field(e)) e.preventDefault();
		lastEnd = now;
	}, opts);
	document.addEventListener("dblclick", stop, opts);

	// already zoomed in: rewriting the viewport tag makes Safari fit the page again
	const vv = window.visualViewport;
	const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
	if (!vv || !meta) return;
	const content = meta.content;
	let busy = false;
	const fit = () => {
		if (busy || vv.scale <= 1.01) return;
		busy = true;
		meta.content = `${content}, minimum-scale=1`;
		requestAnimationFrame(() => {
			meta.content = content;
			window.scrollTo(0, 0);
			busy = false;
		});
	};
	vv.addEventListener("resize", fit);
	// fields zoom in on focus; fit the page again once typing is done
	document.addEventListener("focusout", () => setTimeout(fit, 300));
}
