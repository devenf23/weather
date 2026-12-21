import order from "@windy/layerOrder";

// A screen-space layer between Windy's weather and its cartography.
// Only the animated texture changes between timeline updates.
export function mapField(map, surface) {
  const glMap = map.maplibreMap;
  if (!glMap) {
    // Plain Leaflet (local test harness) has no Windy weather canvas.
    map.getContainer().append(surface);
    return {
      update() {},
      remove() {
        surface.remove();
      },
    };
  }
  const id = "aero-weathernext-weather";
  let program,
    base,
    flow,
    dirty = true,
    trails = null;
  function texture(gl) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    return tex;
  }
  const layer = {
    id,
    type: "custom",
    renderingMode: "2d",
    onAdd(m, gl) {
      program = gl.createProgram();
      for (const [kind, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es
 out vec2 uv;
 void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 uv=vec2(p.x,1.-p.y);
 gl_Position=vec4(2.*p-1.,0.,1.);
 }`,
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es
 precision mediump float;
 in vec2 uv;
 uniform sampler2D weather;
 uniform sampler2D particles;
 out vec4 color;
 void main(){
 vec3 rgb=texture(weather,uv).rgb;
 color=vec4(mix(rgb,vec3(1.),texture(particles,uv).a),1.);
 }`,
        ],
      ]) {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(program));
      const old = gl.getParameter(gl.TEXTURE_BINDING_2D);
      base = texture(gl);
      flow = texture(gl);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(4),
      );
      gl.bindTexture(gl.TEXTURE_2D, old);
      dirty = true;
    },
    render(gl) {
      const active = gl.getParameter(gl.ACTIVE_TEXTURE);
      const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      const prev0 = gl.getParameter(gl.TEXTURE_BINDING_2D);
      gl.bindTexture(gl.TEXTURE_2D, base);
      if (dirty) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          surface,
        );
        dirty = false;
      }
      gl.activeTexture(gl.TEXTURE1);
      const prev1 = gl.getParameter(gl.TEXTURE_BINDING_2D);
      gl.bindTexture(gl.TEXTURE_2D, flow);
      if (trails) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          trails,
        );
        trails = null;
      }
      gl.uniform1i(gl.getUniformLocation(program, "particles"), 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, prev1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, prev0);
      gl.activeTexture(active);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    },
    onRemove(m, gl) {
      gl.deleteTexture(base);
      gl.deleteTexture(flow);
      gl.deleteProgram(program);
    },
  };
  if (map.addMapLibreOrderedLayerToBucket)
    map.addMapLibreOrderedLayerToBucket(layer, order.PARTICLES);
  else glMap.addLayerToBucket(layer, order.PARTICLES);
  return {
    update(canvas) {
      trails = canvas;
      glMap.triggerRepaint();
    },
    remove() {
      if (map.removeMapLibreOrderedLayer) map.removeMapLibreOrderedLayer(id);
      else if (glMap.getLayer(id)) glMap.removeLayer(id);
    },
  };
}
