// The tube follows a closed trefoil. Its surface moves through a screen-space
// ink grid, keeping the printed dots crisp as different lobes pass in front.
(() => {
  const stage = document.querySelector('.orb');
  const canvas = stage.querySelector('canvas');
  const poster = stage.querySelector('img');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
  if (!gl) return;

  const vertex = `
    attribute vec3 position, normal;
    uniform vec2 angles;
    varying vec3 surfaceNormal;
    varying float depth;
    void main() {
      vec2 c = cos(angles), s = sin(angles);
      mat3 yaw = mat3(c.x,0.,-s.x, 0.,1.,0., s.x,0.,c.x);
      mat3 pitch = mat3(1.,0.,0., 0.,c.y,s.y, 0.,-s.y,c.y);
      vec3 p = pitch * yaw * position;
      surfaceNormal = pitch * yaw * normal;
      depth = p.z;
      float w = 1. - .13 * p.z;
      gl_Position = vec4(p.xy * .46, -p.z * .2, w);
    }`;
  const fragment = `
    precision mediump float;
    uniform float edge, cell;
    uniform vec3 touches[8];
    varying vec3 surfaceNormal;
    varying float depth;
    void main() {
      vec2 grid = gl_FragCoord.xy / cell;
      vec2 tile = floor(grid);
      vec2 p = fract(grid) - .5;
      vec3 n = normalize(surfaceNormal);
      float light = clamp(.39 + .49*dot(n,normalize(vec3(-.6,.8,1.)))
                          + .09*depth, 0., 1.);
      float dotInk = 1. - smoothstep(.08+.45*light, .18+.45*light, length(p));
      vec2 uv = gl_FragCoord.xy / edge;
      float trail = 0.;
      for (int i=0; i<8; i++) {
        trail = max(trail, touches[i].z *
          (1.-smoothstep(.015,.16,distance(uv,touches[i].xy))));
      }
      // Three tiny engraved marks: a dash, a cross, and a diagonal.
      float kind = mod(tile.x + 2.*tile.y,3.);
      float stroke = abs(p.y);
      if (kind > .5) stroke = min(stroke,abs(p.x));
      if (kind > 1.5) stroke = abs(p.x-p.y)*.71;
      float glyph = (1.-smoothstep(.06,.16,stroke)) *
                    (1.-smoothstep(.32,.44,max(abs(p.x),abs(p.y))));
      float ink = mix(dotInk, glyph, smoothstep(.1,.7,trail));
      vec3 orange = mix(vec3(.74,.15,.014),vec3(1.,.44,.026),light);
      vec3 tint = mix(orange,vec3(1.,.78,.41),trail);
      gl_FragColor = vec4(tint*ink, ink);
    }`;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  function center(t) {
    const radius = 1.16 + .45 * Math.cos(3*t);
    return [radius*Math.cos(2*t), radius*Math.sin(2*t), .73*Math.sin(3*t)];
  }
  function unit(v) { return v.map(x => x / Math.hypot(...v)); }
  function cross(a,b) {
    return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  }
  const rings = 192, sides = 32;
  const vertices = [], indices = [];
  for (let i=0; i<rings; i++) {
    const t = i/rings * 2*Math.PI;
    const point = center(t), next = center(t+.001);
    const tangent = unit(next.map((v,k) => v-point[k]));
    const across = unit(cross(tangent,[0,0,1]));
    const up = cross(tangent,across);
    for (let j=0; j<sides; j++) {
      const a = j/sides * 2*Math.PI;
      const n = across.map((v,k) => v*Math.cos(a) + up[k]*Math.sin(a));
      vertices.push(...point.map((v,k) => v+.39*n[k]), ...n);
      const ni = (i+1)%rings, nj = (j+1)%sides;
      indices.push(i*sides+j, ni*sides+j, ni*sides+nj, i*sides+j, ni*sides+nj, i*sides+nj);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  for (const [name, offset] of [['position',0], ['normal',12]]) {
    const location = gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location,3,gl.FLOAT,false,24,offset);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  const uniforms = Object.fromEntries(['angles','edge','cell','touches[0]'].map(
    name => [name,gl.getUniformLocation(program,name)]));
  const trail = new Float32Array(24);
  let x = .5, y = .5, aimX = .5, aimY = .5, lastTouch = -10000;
  let visible = true, frame = 0, last = 0, time = 0, cssSize = stage.clientWidth;
  stage.addEventListener('pointermove', event => {
    const rect = stage.getBoundingClientRect();
    aimX = (event.clientX-rect.left)/rect.width;
    aimY = 1-(event.clientY-rect.top)/rect.height;
    const now = performance.now();
    if (now-lastTouch > 30) {
      trail.copyWithin(3,0,21);
      lastTouch = now;
    }
    trail.set([aimX,aimY,1]);
  });
  stage.addEventListener('pointerleave', () => { aimX = aimY = .5; });
  new ResizeObserver(([entry]) => { cssSize = entry.contentRect.width; }).observe(stage);
  function draw(now) {
    const dt = last ? Math.min((now-last)/1000,.08) : 0;
    last = now;
    time += dt;
    const size = Math.max(1,Math.round(cssSize*Math.min(devicePixelRatio,2)));
    if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
    gl.viewport(0,0,size,size);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const ease = 1-Math.exp(-dt*5);
    x += (aimX-x)*ease;
    y += (aimY-y)*ease;
    for (let i=2; i<trail.length; i+=3) trail[i] *= Math.exp(-dt*1.9);
    gl.uniform2f(uniforms.angles,.34+time*.34+(x-.5)*.8,
      -.44+.24*Math.sin(time*.57)+(y-.5)*.65);
    gl.uniform1f(uniforms.edge,size);
    gl.uniform1f(uniforms.cell,Math.max(3,cssSize/123)*size/Math.max(1,cssSize));
    gl.uniform3fv(uniforms['touches[0]'],trail);
    gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
    canvas.hidden = false;
    poster.hidden = true;
    frame = requestAnimationFrame(draw);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    if (reduced.matches || gl.isContextLost()) {
      canvas.hidden = true;
      poster.hidden = false;
    } else if (visible && !document.hidden) {
      frame = requestAnimationFrame(draw);
    }
  }
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(stage);
  reduced.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  canvas.addEventListener('webglcontextlost',sync);
  sync();
})();
