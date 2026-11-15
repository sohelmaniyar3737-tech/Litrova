import { useEffect, useRef } from 'react';
import { Renderer, Program, Triangle, Mesh } from 'ogl';
import './LightRays.css';

/**
 * Decorative ray layer.
 * Default instances retain the original top-center origin and do not rotate.
 * Set raysOrigin="center" on the landing-page book instance to enable
 * centered, rotating, denser tapered rays.
 */
export default function LightRays({
  raysColor = '#a9b99a',
  raysSpeed = 0.24,
  followMouse = false,
  className = '',
  raysOrigin = 'center',
  lightSpread = 0.7,
  rayLength = 1.4,
  noiseAmount = 0.01,
  distortion = 0.005,
  lightMode = false,
}) {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    let renderer;
    let frame = 0;
    let disposed = false;
    let resizeObserver;
    let onPointerMove;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const toRgb = (hex) => {
      const clean = String(hex).replace('#', '');
      const value = Number.parseInt(
        clean.length === 3
          ? clean.split('').map((part) => part + part).join('')
          : clean,
        16
      );

      if (!Number.isFinite(value)) return [0.66, 0.72, 0.60];

      return [
        ((value >> 16) & 255) / 255,
        ((value >> 8) & 255) / 255,
        (value & 255) / 255,
      ];
    };

    try {
      renderer = new Renderer({
        dpr: Math.min(window.devicePixelRatio || 1, 1.5),
        alpha: true,
        antialias: false,
      });

      const gl = renderer.gl;
      gl.canvas.setAttribute('aria-hidden', 'true');
      gl.canvas.style.width = '100%';
      gl.canvas.style.height = '100%';

      const origin =
        raysOrigin === 'top-left' ? [0.12, 0.92]
          : raysOrigin === 'top-right' ? [0.88, 0.92]
            : raysOrigin === 'center' ? [0.5, 0.5]
              : [0.5, 0.98];

      // Only the explicitly centered landing-page instance rotates.
      const rotationSpeed = 0.45;

      const uniforms = {
        uTime: { value: 0 },
        uResolution: { value: [1, 1] },
        uMouse: { value: [0.5, 0.5] },
        uColor: { value: toRgb(raysColor) },
        uOrigin: { value: origin },
        uSpread: { value: lightSpread },
        uLength: { value: rayLength },
        uNoise: { value: noiseAmount },
        uDistortion: { value: distortion },
        uLightMode: { value: lightMode ? 1 : 0 },
        uRotationSpeed: { value: rotationSpeed },
      };

      const program = new Program(gl, {
        vertex: `
          attribute vec2 position;
          void main() {
            gl_Position = vec4(position, 0.0, 1.0);
          }
        `,
        fragment: `
          precision highp float;

          uniform float uTime;
          uniform vec2 uResolution;
          uniform vec2 uMouse;
          uniform vec2 uOrigin;
          uniform vec3 uColor;
          uniform float uSpread;
          uniform float uLength;
          uniform float uNoise;
          uniform float uDistortion;
          uniform float uLightMode;
          uniform float uRotationSpeed;

          void main() {
            vec2 uv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
            vec2 delta = uv - uOrigin;
            delta.x *= uResolution.x / max(uResolution.y, 1.0);

            float angle = atan(delta.x, delta.y);
            float dist = length(delta);
            float spread = max(0.12, uSpread);

            float rotatingAngle = angle - (uTime * uRotationSpeed);

            // Twice the angular frequency adds a ray between each original pair.
            float rayFrequency = (5.0 + spread * 5.0) * 2.0;

            // Rays are broader near the book and taper toward their outer tips.
            float taperPower = mix(
              9.0,
              28.0,
              smoothstep(0.0, 0.9, dist)
            );

            float fan = pow(
              max(0.0, cos(rotatingAngle * rayFrequency)),
              taperPower
            );

            float reach = exp(-dist * (1.0 / max(0.35, uLength)));
            float mouseGlow = exp(-length(uv - uMouse) * 8.0) * 0.08;
            float wave = sin(
              (uv.x * 18.0 + uv.y * 11.0) + uTime * 0.18
            ) * uDistortion;
            float grain = sin(
              dot(uv + wave, vec2(173.3, 91.7)) + uTime
            ) * uNoise;

            float intensity = clamp(
              (fan * reach * 1.05) +
              (reach * 0.28) +
              mouseGlow +
              grain,
              0.0,
              0.82
            );

            float outerFade = 1.0 - smoothstep(0.72, 1.28, dist);
            float alpha = intensity * outerFade *
              (uLightMode > 0.5 ? 0.92 : 1.0);

            gl_FragColor = vec4(uColor, alpha);
          }
        `,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });

      const mesh = new Mesh(gl, {
        geometry: new Triangle(gl),
        program,
      });

      host.replaceChildren(gl.canvas);

      const resize = () => {
        if (!host.isConnected || disposed) return;

        const width = Math.max(1, host.clientWidth);
        const height = Math.max(1, host.clientHeight);

        renderer.setSize(width, height);
        uniforms.uResolution.value = [gl.canvas.width, gl.canvas.height];
      };

      resize();

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);
      } else {
        window.addEventListener('resize', resize);
      }

      if (followMouse) {
        onPointerMove = (event) => {
          const rect = host.getBoundingClientRect();

          uniforms.uMouse.value = [
            Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
            1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height))),
          ];
        };

        host.addEventListener('pointermove', onPointerMove, { passive: true });
      }

      const render = (time) => {
        if (disposed) return;

        uniforms.uTime.value = reducedMotion
          ? 0
          : time * 0.001 * raysSpeed;

        renderer.render({ scene: mesh });

        if (!reducedMotion) {
          frame = requestAnimationFrame(render);
        }
      };

      frame = requestAnimationFrame(render);

      return () => {
        disposed = true;
        cancelAnimationFrame(frame);
        resizeObserver?.disconnect();
        window.removeEventListener('resize', resize);

        if (onPointerMove) {
          host.removeEventListener('pointermove', onPointerMove);
        }

        host.replaceChildren();
        renderer?.gl?.getExtension('WEBGL_lose_context')?.loseContext();
      };
    } catch (error) {
      console.warn('Litrova LightRays could not initialize:', error);

      return () => {
        disposed = true;
        cancelAnimationFrame(frame);
        resizeObserver?.disconnect();

        if (onPointerMove) {
          host.removeEventListener('pointermove', onPointerMove);
        }
      };
    }
  }, [
    raysColor,
    raysSpeed,
    followMouse,
    raysOrigin,
    lightSpread,
    rayLength,
    noiseAmount,
    distortion,
    lightMode,
  ]);

  return (
    <div
      ref={hostRef}
      className={`light-rays ${className}`.trim()}
      aria-hidden="true"
    />
  );
}
