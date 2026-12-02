(function () {
  "use strict";

  // The shaders and single-mesh GLB layout follow the supplied Ainearth demo.
  const vertex = `
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    uniform float yaw;
    uniform vec2 size;
    varying vec2 tex;
    varying vec3 litNormal;
    void main() {
      float s = sin(yaw), c = cos(yaw);
      mat3 spin = mat3(c, 0., -s, 0., 1., 0., s, 0., c);
      vec3 p = spin * position;
      tex = uv;
      litNormal = spin * normal;
      gl_Position = vec4(p.xy * size, -p.z * .48, 1.);
    }`;
  const fragment = `
    precision mediump float;
    varying vec2 tex;
    varying vec3 litNormal;
    uniform sampler2D surface;
    uniform float brightness;
    void main() {
      float light = max(0., dot(normalize(litNormal), normalize(vec3(-.65, .44, .8))));
      gl_FragColor = vec4(texture2D(surface, tex).rgb * (.56 + .53 * light) * brightness, 1.);
    }`;

  function parseGLB(bytes) {
    const view = new DataView(bytes);
    const binary = 20 + view.getUint32(12, true);
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
        view.getUint32(8, true) !== bytes.byteLength || view.getUint32(16, true) !== 0x4e4f534a ||
        view.getUint32(binary + 4, true) !== 0x004e4942) throw new Error("Invalid Ainearth GLB");
    const model = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, binary - 20)));
    return {
      model,
      bufferView(index) {
        const buffer = model.bufferViews[index];
        return new Uint8Array(bytes, binary + 8 + (buffer.byteOffset ?? 0), buffer.byteLength);
      }
    };
  }

  async function loadTexture(glb, path) {
    const image = new Image();
    image.src = path;
    try {
      await image.decode();
      return image;
    } catch {
      const { model, bufferView } = glb;
      const embedded = model.images[0];
      const url = URL.createObjectURL(new Blob([bufferView(embedded.bufferView)], { type: embedded.mimeType }));
      try {
        image.src = url;
        await image.decode();
        return image;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  globalThis.createGLAinearth = async function (canvas, { planetModel, planetTexture, brightness }, signal) {
    const response = await fetch(planetModel, { signal });
    if (!response.ok) throw new Error("Ainearth model could not be loaded");
    const glb = parseGLB(await response.arrayBuffer());
    signal.throwIfAborted();
    const image = await loadTexture(glb, planetTexture);
    signal.throwIfAborted();

    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL is unavailable");
    const buffers = [];
    const shaders = [];
    const program = gl.createProgram();
    const texture = gl.createTexture();
    const dispose = () => {
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      // Release the drawing buffer while keeping the canvas reusable.
      canvas.width = canvas.height = 1;
    };

    try {
      for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(kind);
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      const { model, bufferView } = glb;
      const mesh = model.meshes[0].primitives[0];
      function bind(target, index) {
        const accessor = model.accessors[index];
        const buffer = gl.createBuffer();
        buffers.push(buffer);
        gl.bindBuffer(target, buffer);
        gl.bufferData(target, bufferView(accessor.bufferView), gl.STATIC_DRAW);
        return accessor;
      }
      for (const [name, attr, count] of [["position", "POSITION", 3], ["normal", "NORMAL", 3], ["uv", "TEXCOORD_0", 2]]) {
        const accessor = bind(gl.ARRAY_BUFFER, mesh.attributes[attr]);
        const location = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, count, accessor.componentType, Boolean(accessor.normalized),
          model.bufferViews[accessor.bufferView].byteStride ?? 0, accessor.byteOffset ?? 0);
      }
      const indices = bind(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      if (gl.getError() !== gl.NO_ERROR) throw new Error("Ainearth texture or mesh could not be uploaded");

      const yaw = gl.getUniformLocation(program, "yaw");
      const size = gl.getUniformLocation(program, "size");
      gl.uniform1f(gl.getUniformLocation(program, "brightness"), brightness);
      return {
        dispose,
        draw(angle, fraction) {
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.uniform1f(yaw, angle);
          gl.uniform2f(size, fraction * canvas.height / canvas.width, fraction);
          gl.drawElements(gl.TRIANGLES, indices.count, indices.componentType, indices.byteOffset ?? 0);
        }
      };
    } catch (error) {
      dispose();
      throw error;
    }
  };
}());
