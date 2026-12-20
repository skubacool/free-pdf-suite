// WebGL path for adjustments: same tables + colour terms as photoengine.adjustPixels, run
// on the graphics chip so sliders update live. Returns null when WebGL is missing or the
// picture is larger than the chip's texture limit; callers then use the CPU path.
import { buildLuts, colourTerms } from './photoengine.js';

let G = null;
const VS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
const FS = `precision mediump float;varying vec2 v;uniform sampler2D img;uniform sampler2D lut;
uniform float sat,vib,temp,tint;
void main(){vec4 c=texture2D(img,v);
 vec3 a=c.a>0.?c.rgb/c.a:c.rgb;
 float r=texture2D(lut,vec2((a.r*255.+.5)/256.,.5)).r;
 float g=texture2D(lut,vec2((a.g*255.+.5)/256.,.5)).g;
 float b=texture2D(lut,vec2((a.b*255.+.5)/256.,.5)).b;
 vec3 o=vec3(r+temp,g-tint,b-temp);
 float l=dot(o,vec3(.2126,.7152,.0722));
 float s=sat*(1.+vib*(1.-(max(o.r,max(o.g,o.b))-min(o.r,min(o.g,o.b)))));
 o=clamp(vec3(l)+(o-vec3(l))*s,0.,1.);
 gl_FragColor=vec4(o*c.a,c.a);}`;

function init() {
  if (G !== null) return G;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) { G = false; return G; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    const timg = tex(), tlut = tex();
    gl.uniform1i(gl.getUniformLocation(pr, 'img'), 0); gl.uniform1i(gl.getUniformLocation(pr, 'lut'), 1);
    const u = Object.fromEntries(['sat', 'vib', 'temp', 'tint'].map((n) => [n, gl.getUniformLocation(pr, n)]));
    G = { canvas, gl, timg, tlut, u, max: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
  } catch (_) { G = false; }
  return G;
}

export const glAvailable = () => !!init();

/** Adjusted copy of src drawn into a WebGL canvas (reused: copy it before the next call), or null. */
export function glAdjust(src, adj, luts) {
  const g = init(); if (!g || src.width > g.max || src.height > g.max) return null;
  const { gl, canvas } = g;
  if (canvas.width !== src.width || canvas.height !== src.height) { canvas.width = src.width; canvas.height = src.height; }
  gl.viewport(0, 0, src.width, src.height);
  const L = luts || buildLuts(adj); const lut = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) { lut[i * 4] = L[0][i]; lut[i * 4 + 1] = L[1][i]; lut[i * 4 + 2] = L[2][i]; lut[i * 4 + 3] = 255; }
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.tlut);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.timg);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch (_) { return null; }
  const c = colourTerms(adj);
  gl.uniform1f(g.u.sat, c.sat); gl.uniform1f(g.u.vib, c.vib); gl.uniform1f(g.u.temp, c.temp); gl.uniform1f(g.u.tint, c.tint);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  if (gl.getError() !== gl.NO_ERROR) return null;
  return canvas;
}
