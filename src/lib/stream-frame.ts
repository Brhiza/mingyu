/** Publish the latest accumulated text at most once every two frames on a 60 Hz display. */
export function createStreamFrame(render: () => void) {
  let frame: number | null = null;
  let lastRender = -Infinity;

  const tick = (now: number) => {
    if (now >= lastRender && now - lastRender < 32) {
      frame = requestAnimationFrame(tick);
      return;
    }
    frame = null;
    lastRender = now;
    render();
  };

  return {
    schedule() {
      frame ??= requestAnimationFrame(tick);
    },
    cancel() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
