// ===== 乗り物をまとめて描く専用レイヤー =====
// 以前は毎コマ、全車両の位置を地図ライブラリ（MapLibre）にデータとして渡していた。
// 渡すたびに裏で地図タイルを作り直すため、動きが追いつかずかくついていた。
// ここでは位置を直接 WebGL に渡し、毎コマ1回でまとめて描く。

const mercX = lng => (lng + 180) / 360;
const mercY = lat => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;

const colorCache = {};
function rgbOf(hex) {
  if (colorCache[hex]) return colorCache[hex];
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.fillStyle = hex;
  const n = parseInt(ctx.fillStyle.slice(1), 16);
  return (colorCache[hex] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
}

// 画像を1枚の大きな画像（アトラス）に並べる。images は { 名前: ImageData }
function packImages(images) {
  const gap = 8, width = 2048, places = {};
  let x = gap, y = gap, rowH = 0;
  for (const [name, { width: w, height: h }] of Object.entries(images)) {
    if (x + w + gap > width) { x = gap; y += rowH + gap; rowH = 0; }
    places[name] = { x, y, w, h };
    x += w + gap;
    rowH = Math.max(rowH, h);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = y + rowH + gap;
  const ctx = canvas.getContext("2d");
  for (const [name, p] of Object.entries(places)) ctx.putImageData(images[name], p.x, p.y);
  return { canvas, places };
}

const SPRITE_VERT = `
attribute vec4 a_pos; attribute vec2 a_uv; varying vec2 v_uv;
void main() { gl_Position = a_pos; v_uv = a_uv; }`;
const SPRITE_FRAG = `
precision mediump float;
uniform sampler2D u_image; varying vec2 v_uv;
void main() { gl_FragColor = texture2D(u_image, v_uv); }`;

// 丸い光。MapLibre の circle レイヤーと同じ式なので見た目も同じになる
const DOT_VERT = `
attribute vec4 a_pos; attribute vec2 a_corner; attribute vec4 a_color; attribute vec4 a_stroke; attribute vec2 a_shape;
varying vec2 v_corner; varying vec4 v_color; varying vec4 v_stroke; varying vec2 v_shape;
void main() { gl_Position = a_pos; v_corner = a_corner; v_color = a_color; v_stroke = a_stroke; v_shape = a_shape; }`;
const DOT_FRAG = `
precision highp float;
varying vec2 v_corner; varying vec4 v_color; varying vec4 v_stroke; varying vec2 v_shape;
void main() {
  float len = length(v_corner);
  float inside = 1.0 - smoothstep(1.0 - v_shape.x, 1.0, len);
  float ring = smoothstep(v_shape.y - v_shape.x, v_shape.y, len);
  gl_FragColor = inside * mix(vec4(v_color.rgb, 1.0) * v_color.a, vec4(v_stroke.rgb, 1.0) * v_stroke.a, ring);
}`;

const SPRITE_FLOATS = 6, DOT_FLOATS = 16;
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];

// 使い方: layer.dots と layer.sprites を毎コマ入れ替え、map.triggerRepaint() を呼ぶ
//   dots:    { x, y（メルカトル座標）, color, radius, blur, opacity, stroke, strokeColor, strokeOpacity }（stroke は縁の太さ、0なら縁なし）
//   sprites: { x, y, bearing, icon, flat, size, memo }
//     flat=true は地面と平行に寝かせて置く（飛行機）。z はその高さ（メルカトル座標の長さ、省略時は地面）。それ以外は画面に立てて線路の角度に回す（電車）。
//     level は重ねる順（大きいほど上）。memo は前のコマの左右の向きを覚えておくための、車両ごとのオブジェクト。
function createVehicleLayer(id, images = {}, spriteStyle = null) {
  const { canvas, places } = packImages(images);
  let map, gl, sprite = null, dot = null, texture;
  let data = new Float32Array(0);

  function makeProgram(vert, frag, attributes) {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    attributes.forEach(([name], i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    return { program, attributes, buffer: gl.createBuffer() };
  }

  function setup() {
    sprite = makeProgram(SPRITE_VERT, SPRITE_FRAG, [["a_pos", 4], ["a_uv", 2]]);
    dot = makeProgram(DOT_VERT, DOT_FRAG, [["a_pos", 4], ["a_corner", 2], ["a_color", 4], ["a_stroke", 4], ["a_shape", 2]]);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // 小さく描いても模様がちらつかないよう、縮小版の画像も用意しておく（WebGL2 のみ）
    const small = gl.texStorage2D ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
    if (gl.texStorage2D) gl.generateMipmap(gl.TEXTURE_2D);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, small], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]
    ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  }

  function drawBatch({ program, attributes, buffer }, floats, vertices) {
    if (vertices === 0) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, vertices * floats), gl.DYNAMIC_DRAW);
    let offset = 0;
    attributes.forEach(([, size], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, floats * 4, offset * 4);
      offset += size;
    });
    gl.drawArrays(gl.TRIANGLES, 0, vertices);
    attributes.forEach((_, i) => gl.disableVertexAttribArray(i));
  }

  const reserve = n => { if (data.length < n) data = new Float32Array(Math.ceil(n * 1.5)); };

  return {
    id, type: "custom", renderingMode: "2d",
    dots: [], sprites: [],

    onAdd(m, context) {
      map = m; gl = context;
      setup();
      map.on("webglcontextrestored", setup);
    },

    render(_, m) {
      const ratio = map.getPixelRatio();
      const W = gl.drawingBufferWidth / ratio, H = gl.drawingBufferHeight / ratio;
      const center = map.getCenter(), zoom = map.getZoom();
      const wAt = (x, y, z = 0) => m[3] * x + m[7] * y + m[11] * z + m[15];
      const camera = wAt(mercX(center.lng), mercY(center.lat)); // 画面中央までの距離
      // メルカトル座標を画面座標（中央が原点、px、下向きが正）に直す。画面外なら null
      const toScreen = (x, y, margin, z = 0) => {
        const w = wAt(x, y, z);
        if (w <= 0) return null;
        const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * W / 2;
        const sy = -((m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * H / 2;
        return Math.abs(sx) > W / 2 + margin || Math.abs(sy) > H / 2 + margin ? null : { sx, sy, w };
      };

      // 丸い光（バス・フェリー・車）
      reserve(this.dots.length * 6 * DOT_FLOATS);
      let n = 0;
      for (const d of this.dots) {
        const at = toScreen(d.x, d.y, 60);
        if (!at) continue;
        const full = d.radius + d.stroke;
        const size = full * camera / at.w;
        const blur = Math.max(1 / ratio / full, d.blur);
        const [r, g, b] = rgbOf(d.color);
        const [sr, sg, sb] = d.stroke ? rgbOf(d.strokeColor) : [r, g, b]; // 縁なしなら塗りと同じ色
        for (const [cx, cy] of CORNERS) {
          data[n++] = (at.sx + cx * size) * 2 / W;
          data[n++] = -(at.sy + cy * size) * 2 / H;
          data[n++] = 0; data[n++] = 1;
          data[n++] = cx; data[n++] = cy;
          data[n++] = r; data[n++] = g; data[n++] = b; data[n++] = d.opacity;
          data[n++] = sr; data[n++] = sg; data[n++] = sb; data[n++] = d.stroke ? d.strokeOpacity : d.opacity;
          data[n++] = blur; data[n++] = d.radius / full;
        }
      }
      drawBatch(dot, DOT_FLOATS, n / DOT_FLOATS);

      if (this.sprites.length === 0) return;

      // 電車と飛行機。手前（画面の下）にあるものほど上に重ねる
      const style = spriteStyle(zoom);
      const visible = [];
      for (const s of this.sprites) {
        const at = toScreen(s.x, s.y, 150, s.z);
        if (at) visible.push({ s, at });
      }
      visible.sort((a, b) => a.s.level - b.s.level || a.at.sy - b.at.sy);
      reserve(visible.length * 6 * SPRITE_FLOATS);
      n = 0;
      for (const { s, at } of visible) {
        const p = places[s.icon + (s.flat ? "" : style.suffix)];
        const east = Math.sin(s.bearing * Math.PI / 180), north = Math.cos(s.bearing * Math.PI / 180);
        let hw, hh, cos = 1, sin = 0, flip = false;
        if (s.flat) {
          const px = 1 / (512 * 2 ** zoom); // 画面1pxぶんのメルカトル距離
          hw = p.w / 2 * s.size * px * (0.5 + 0.5 * at.w / camera);
          hh = p.h / 2 * s.size * px * (0.5 + 0.5 * at.w / camera);
        } else {
          const scale = style.size / style.pixelRatio * Math.min(4, 0.5 + 0.5 * camera / at.w);
          hw = p.w / 2 * scale; hh = p.h / 2 * scale;
          // 進む先を画面に写して、線路の角度に合わせる。左へ進むときは左右反転した絵を使い、
          // 上下が逆さにならないようにする。
          const ahead = toScreen(s.x + east * 5e-6, s.y - north * 5e-6, Infinity);
          const dx = ahead ? ahead.sx - at.sx : 1, dy = ahead ? ahead.sy - at.sy : 0;
          const len = Math.hypot(dx, dy) || 1;
          // 真上・真下に近い向きでは、直前の左右を保ってちらつきを防ぐ
          if (s.memo.left === undefined || Math.abs(dx) / len > 0.12) s.memo.left = dx < 0;
          flip = s.memo.left;
          cos = (flip ? -dx : dx) / len; sin = (flip ? -dy : dy) / len;
        }
        for (const [cx, cy] of CORNERS) {
          const ox = cx * hw, oy = cy * hh;
          if (s.flat) {
            const x = s.x + ox * north - oy * east, y = s.y + ox * east + oy * north, z = s.z || 0;
            data[n++] = m[0] * x + m[4] * y + m[8] * z + m[12];
            data[n++] = m[1] * x + m[5] * y + m[9] * z + m[13];
            data[n++] = 0; data[n++] = wAt(x, y, z);
          } else {
            data[n++] = (at.sx + ox * cos - oy * sin) * 2 / W;
            data[n++] = -(at.sy + ox * sin + oy * cos) * 2 / H;
            data[n++] = 0; data[n++] = 1;
          }
          data[n++] = (p.x + p.w * (flip ? 1 - cx : 1 + cx) / 2) / canvas.width;
          data[n++] = (p.y + p.h * (1 + cy) / 2) / canvas.height;
        }
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      drawBatch(sprite, SPRITE_FLOATS, n / SPRITE_FLOATS);
    }
  };
}

// ===== 小さなバスの点を何千台もまとめて描くレイヤー =====
// 1台につき位置を2つの数だけ渡し、画面のどこに置くかと、丸い形の計算は GPU に任せる。
//   layer.fleet（buses.js）の positions と count を読んで描く。style は { radius, glow, opacity }
const BUS_VERT = `
attribute vec2 a_offset; uniform mat4 u_matrix; uniform float u_size; uniform float u_camera;
void main() { gl_Position = u_matrix * vec4(a_offset, 0.0, 1.0); gl_PointSize = u_size * u_camera / gl_Position.w; }`;
const BUS_FRAG = `
precision mediump float;
uniform float u_glow; uniform float u_opacity; uniform float u_core;
void main() {
  float len = length(gl_PointCoord - 0.5) * 2.0;
  float glow = (1.0 - smoothstep(0.1, 1.0, len)) * u_glow;
  float core = (1.0 - smoothstep(u_core * 0.7, u_core * 1.15, len)) * u_opacity;
  gl_FragColor = vec4(core + glow * (1.0 - core));
}`;

function createBusLayer(id, fleet, styleAt) {
  let map, gl, program, buffer, at, uniforms, data = new Float32Array(0);

  function setup() {
    program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, BUS_VERT], [gl.FRAGMENT_SHADER, BUS_FRAG]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    buffer = gl.createBuffer();
    at = gl.getAttribLocation(program, "a_offset");
    uniforms = Object.fromEntries(["u_matrix", "u_size", "u_camera", "u_glow", "u_opacity", "u_core"].map(n => [n, gl.getUniformLocation(program, n)]));
  }

  return {
    id, type: "custom", renderingMode: "2d", visible: true,

    onAdd(m, context) {
      map = m; gl = context;
      setup();
      map.on("webglcontextrestored", setup);
    },

    render(_, m) {
      const n = fleet.count;
      if (!this.visible || n === 0) return;
      // GPU の小数は桁が足りず拡大すると震えるので、画面の中心からの差にして渡す
      const { lng, lat } = map.getCenter(), cx = mercX(lng), cy = mercY(lat);
      if (data.length < n * 2) data = new Float32Array(Math.ceil(n * 2.6));
      for (let i = 0; i < n * 2; i += 2) {
        data[i] = fleet.positions[i] - cx;
        data[i + 1] = fleet.positions[i + 1] - cy;
      }
      const matrix = Float32Array.from(m);
      for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * cx + m[4 + i] * cy + m[12 + i];
      const { radius, glow, opacity } = styleAt(map.getZoom());
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniforms.u_matrix, false, matrix);
      gl.uniform1f(uniforms.u_size, radius * 5 * map.getPixelRatio()); // 光の直径は点の2.5倍
      gl.uniform1f(uniforms.u_camera, matrix[15]);
      gl.uniform1f(uniforms.u_glow, glow);
      gl.uniform1f(uniforms.u_opacity, opacity);
      gl.uniform1f(uniforms.u_core, 0.4);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 2), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.disableVertexAttribArray(at);
    }
  };
}
