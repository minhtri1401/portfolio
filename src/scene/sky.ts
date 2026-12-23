import * as THREE from 'three';

export const SUN = new THREE.Vector3(-0.86, 0.35, 0.36).normalize();
export const FOG = new THREE.Color('#9fb9ae');

/**
 * The sky just after a shower: a clearing, pale-gold horizon under a dark
 * storm shelf. Baked once to an equirectangular target, then used for the
 * background, the water's reflection and image-based light.
 */
export function bakeSky(renderer: THREE.WebGLRenderer, width: number) {
  const target = new THREE.WebGLRenderTarget(width, width / 2, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
  });
  target.texture.mapping = THREE.EquirectangularReflectionMapping;
  target.texture.wrapS = THREE.RepeatWrapping;
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    uniforms: { sun: { value: SUN }, fog: { value: FOG } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      varying vec2 vUv; uniform vec3 sun; uniform vec3 fog;
      float hash(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<6;i++){ s+=a*noise(p); p=p*2.03+vec3(7.1,3.3,1.7); a*=.5; } return s; }
      vec3 srgb(float r,float g,float b){ return pow(vec3(r,g,b)/255., vec3(2.2)); }
      void main(){
        float phi = (vUv.x - .5) * 6.2831853, th = (vUv.y - .5) * 3.14159265;
        vec3 d = vec3(cos(th)*cos(phi), sin(th), cos(th)*sin(phi));
        float h = max(d.y, 0.);
        float s = max(dot(d, sun), 0.);
        vec3 low = mix(fog, srgb(238.,214.,150.), .25 + .75*pow(s, 2.));
        vec3 mid = srgb(86.,138.,142.);
        vec3 storm = srgb(24.,66.,80.);
        vec3 col = mix(low, mid, smoothstep(.0, .2, h));
        col = mix(col, storm, smoothstep(.1, .44, h));
        // Storm shelf: long, flattened cloud masses, lit from the sun side
        vec3 q = d / (h + .22) * vec3(1.15, 1., 1.15);
        float c = fbm(q*1.5 + 3.);
        float cl = fbm(q*1.5 + 3. + sun*.35);
        float shelf = smoothstep(.43, .68, c) * smoothstep(.03, .2, h);
        vec3 cloud = mix(srgb(30.,70.,82.), srgb(62.,108.,116.), smoothstep(-.02, .16, c - cl + .04));
        cloud = mix(cloud, srgb(240.,214.,160.), pow(s, 5.) * .5);
        col = mix(col, cloud, shelf * .62);
        // Towering cumulus, far off, catching the sun
        float az = atan(d.z, d.x);
        float tower = fbm(vec3(cos(az)*4.5, d.y*9., sin(az)*4.5));
        float edge = .05 + .20*fbm(vec3(cos(az)*2.2+9., 0., sin(az)*2.2));
        float cum = smoothstep(.02, -.05, d.y - edge*tower*1.9) * smoothstep(-.01, .05, h);
        float lit = fbm(vec3(cos(az)*4.5, d.y*9., sin(az)*4.5) + vec3(-.35,.4,.3));
        vec3 cumc = mix(srgb(112.,150.,150.), srgb(246.,232.,196.), smoothstep(-.08,.14, tower - lit + .05));
        col = mix(col, mix(cumc, low, .35), cum * .7);
        col += srgb(255.,220.,140.) * (pow(s, 90.)*1.6 + pow(s, 9.)*.35);
        col = mix(fog, col, smoothstep(-.005, .05, d.y));
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  material.dispose();
  quad.geometry.dispose();
  return target;
}
