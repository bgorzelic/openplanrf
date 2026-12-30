const canvas = document.querySelector('canvas');
const overlay = document.querySelector('.overlay');
const select = document.querySelector('#active-ap');
const reset = document.querySelector('#reset');
const position = document.querySelector('#position');
const status = document.querySelector('#status');

const palette = [[32, 30, 72], [49, 94, 132], [67, 167, 154], [237, 206, 118]];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function renderer(columns, rows) {
  const gl = canvas.getContext('webgl2');
  if (!gl) throw new Error('This browser needs WebGL 2 enabled.');
  function shader(type, source) {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, source);
    gl.compileShader(handle);
    if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(handle));
    }
    return handle;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    out vec2 uv;
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      uv = vec2(p.x, 1.0 - p.y);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision mediump float;
    in vec2 uv;
    uniform sampler2D heatmap;
    out vec4 color;
    void main() { color = texture(heatmap, uv); }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
    gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
  }
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  }
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, columns, rows);
  const pixels = new Uint8Array(columns * rows * 4);
  return values => {
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round(canvas.clientHeight * devicePixelRatio);
    if (!width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    for (let i = 0; i < values.length; i++) {
      const scale = clamp((values[i] + 90) / 55, 0, 1) * (palette.length - 1);
      const segment = Math.min(Math.floor(scale), palette.length - 2);
      const mix = scale - segment;
      for (let c = 0; c < 3; c++) {
        pixels[i * 4 + c] = Math.round(palette[segment][c] * (1 - mix) + palette[segment + 1][c] * mix);
      }
      pixels[i * 4 + 3] = 255;
    }
    gl.viewport(0, 0, width, height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, columns, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

async function fetchFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Unable to load ${path} (HTTP ${response.status}).`);
  return response;
}

async function load() {
  const [fixture, wasm] = await Promise.all([
    fetchFile('../fixtures/five-ap.json').then(response => response.json()),
    fetchFile('./openplan_offline_rf.wasm').then(response => response.arrayBuffer()).then(bytes => WebAssembly.instantiate(bytes)),
  ]);
  const rf = wasm.instance.exports;
  const columns = rf.rf_columns();
  const rows = rf.rf_rows();
  let draw = renderer(columns, rows);
  const width = fixture.grid.columns * fixture.grid.step_m;
  const height = fixture.grid.rows * fixture.grid.step_m;
  const [originX, originY, receiverZ] = fixture.grid.origin_m;
  const minX = originX - fixture.grid.step_m / 2;
  const minY = originY - fixture.grid.step_m / 2;
  const aps = fixture.aps.map(ap => ({ ...ap, xy: ap.position_m.slice(0, 2) }));
  let active = 0;
  let frame = 0;
  let drag;
  let contextLost = false;

  const xPercent = x => (x - minX) / width * 100;
  const yPercent = y => (y - minY) / height * 100;
  for (const { min_m: min, max_m: max } of fixture.obstacles) {
    if (receiverZ <= min[2] || receiverZ >= max[2]) continue;
    const wall = document.createElement('div');
    wall.className = 'wall';
    wall.style.left = `${xPercent(min[0])}%`;
    wall.style.top = `${yPercent(min[1])}%`;
    wall.style.width = `${(max[0] - min[0]) / width * 100}%`;
    wall.style.height = `${(max[1] - min[1]) / height * 100}%`;
    overlay.append(wall);
  }

  const markers = aps.map((ap, index) => {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'ap';
    marker.textContent = ap.id.toUpperCase();
    marker.setAttribute('aria-describedby', 'instructions');
    select.add(new Option(marker.textContent, index));
    overlay.append(marker);
    marker.addEventListener('click', () => choose(index));
    marker.addEventListener('pointerdown', event => {
      if (drag || event.button !== 0) return;
      choose(index);
      marker.setPointerCapture(event.pointerId);
      drag = { index, pointer: event.pointerId, x: event.clientX, y: event.clientY, origin: [...ap.xy] };
    });
    marker.addEventListener('pointermove', event => {
      if (drag?.pointer !== event.pointerId || drag.index !== index) return;
      const rect = overlay.getBoundingClientRect();
      move(index, drag.origin[0] + (event.clientX - drag.x) * width / rect.width,
        drag.origin[1] + (event.clientY - drag.y) * height / rect.height);
    });
    marker.addEventListener('lostpointercapture', event => {
      if (drag?.pointer === event.pointerId) drag = undefined;
    });
    marker.addEventListener('keydown', event => {
      const offset = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!offset) return;
      event.preventDefault();
      choose(index);
      move(index, ap.xy[0] + offset[0] * 0.25, ap.xy[1] + offset[1] * 0.25);
    });
    return marker;
  });

  function schedule() {
    if (!frame && !contextLost) frame = requestAnimationFrame(render);
  }
  function render() {
    frame = 0;
    if (contextLost) return;
    for (const [index, marker] of markers.entries()) {
      const [x, y] = aps[index].xy;
      marker.style.left = `${xPercent(x)}%`;
      marker.style.top = `${yPercent(y)}%`;
      marker.setAttribute('aria-pressed', String(index === active));
    }
    const [x, y] = aps[active].xy;
    position.value = `X ${x.toFixed(2)} m · Y ${y.toFixed(2)} m · Z ${aps[active].position_m[2].toFixed(2)} m`;
    const pointer = rf.rf_predict(active, x, y);
    if (!pointer) {
      status.textContent = 'The Rust predictor could not compute this layer.';
      return;
    }
    draw(new Float64Array(rf.memory.buffer, pointer, columns * rows));
  }
  function choose(index) {
    active = index;
    select.value = index;
    schedule();
  }
  function move(index, x, y) {
    aps[index].xy = [clamp(x, minX + 0.25, minX + width - 0.25),
      clamp(y, minY + 0.25, minY + height - 0.25)];
    schedule();
  }

  select.addEventListener('change', () => choose(Number(select.value)));
  reset.addEventListener('click', () => {
    aps.forEach(ap => { ap.xy = ap.position_m.slice(0, 2); });
    schedule();
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    status.textContent = 'WebGL rendering paused.';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    draw = renderer(columns, rows);
    contextLost = false;
    status.textContent = '';
    schedule();
  });
  new ResizeObserver(schedule).observe(canvas);
  select.disabled = false;
  reset.disabled = false;
  status.textContent = '';
  choose(0);
}

load().catch(error => {
  status.textContent = `${error.message} Build and serve the viewer as described in the README.`;
});
