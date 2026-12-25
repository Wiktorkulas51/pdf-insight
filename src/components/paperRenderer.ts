import fragment from "./paper.frag?raw";
const vertex = `#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(p*2.-1.,0.,1.);
}`;

export function mountPaper(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0,
    previous = 0,
    time = 0,
    x = 0.5,
    y = 0.5,
    tx = 0.5,
    ty = 0.5,
    pressure = 0,
    drag = 0,
    lastInput = -5000;
  let program: WebGLProgram | null = null;
  let uniforms: Record<string, WebGLUniformLocation | null> = {};
  function build() {
    if (!gl) return;
    program = gl.createProgram();
    if (!program) return;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) continue;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      program = null;
      return;
    }
    gl.useProgram(program);
    uniforms = Object.fromEntries(
      ["resolution", "pointer", "time", "touch", "drag"].map((key) => [
        key,
        gl.getUniformLocation(program!, key),
      ]),
    );
    canvas.dataset.ready = "true";
    refresh();
  }
  function pointer(e: PointerEvent | DragEvent) {
    if (reduced.matches) return;
    const rect = canvas.getBoundingClientRect();
    tx = (e.clientX - rect.left) / rect.width;
    ty = (e.clientY - rect.top) / rect.height;
    lastInput = performance.now();
  }
  function draw(now: number) {
    if (!gl || !program || document.hidden) return;
    const still = reduced.matches || canvas.dataset.paused === "true";
    const active = now - lastInput < 1600 && !still;
    const dragging = canvas.dataset.dragging === "true" && !still;
    if (!still) frame = requestAnimationFrame(draw);
    const gap = now - previous;
    if (!still && previous && gap < 1000 / (active || dragging ? 45 : 24) - 1)
      return;
    const delta = still ? 0 : Math.min(gap, 80) / 1000;
    previous = now;
    const ease = still ? 1 : 1 - Math.exp(-delta * 6);
    x += ((active ? tx : 0.5) - x) * ease;
    y += ((active ? ty : 0.5) - y) * ease;
    pressure += ((active ? 1 : 0) - pressure) * ease;
    drag += ((dragging ? 1 : 0) - drag) * ease;
    time += delta * (1 + drag * 1.5);
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    gl.uniform2f(uniforms.pointer, x, y);
    gl.uniform1f(uniforms.time, time);
    gl.uniform1f(uniforms.touch, pressure);
    gl.uniform1f(uniforms.drag, drag);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (!gl || !program || document.hidden) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    // Bound fragment work on high-DPI screens.
    const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(1250000 / (w * h)));
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    previous = 0;
    draw(performance.now());
  }
  function lost(e: Event) {
    e.preventDefault();
    cancelAnimationFrame(frame);
    program = null;
    delete canvas.dataset.ready;
  }
  const observer = new ResizeObserver(refresh);
  observer.observe(canvas);
  const activity = new MutationObserver(refresh);
  activity.observe(canvas, {
    attributes: true,
    attributeFilter: ["data-paused"],
  });
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", build);
  window.addEventListener("pointermove", pointer, { passive: true });
  window.addEventListener("dragover", pointer, { passive: true });
  document.addEventListener("visibilitychange", refresh);
  reduced.addEventListener("change", refresh);
  build();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    activity.disconnect();
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", build);
    window.removeEventListener("pointermove", pointer);
    window.removeEventListener("dragover", pointer);
    document.removeEventListener("visibilitychange", refresh);
    reduced.removeEventListener("change", refresh);
    gl.deleteProgram(program);
    delete canvas.dataset.ready;
  };
}
