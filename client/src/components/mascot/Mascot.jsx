// React wrapper for the Litrova 3D mascot.
//
//   <Mascot mood="idle" size={260} />
//
// or drive it from events with a ref:
//
//   const mascot = useRef(null);
//   mascot.current.react('happy', 2000);

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { createMascot } from './mascot3d.js';

const Mascot = forwardRef(function Mascot(
  { mood = 'idle', size = 260, followPointer = true, sleepAfter = 25000, intro = true, palette = 'lito', onPoke, className, style },
  ref
) {
  const host = useRef(null);
  const engine = useRef(null);

  // create once (StrictMode-safe: the cleanup disposes, the re-run recreates)
  useEffect(() => {
    engine.current = createMascot(host.current, { mood, followPointer, sleepAfter, intro, palette, onPoke });
    return () => {
      engine.current?.dispose();
      engine.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the base mood in sync with the prop
  useEffect(() => {
    engine.current?.setMood(mood);
  }, [mood]);

  useImperativeHandle(
    ref,
    () => ({
      setMood: (m) => engine.current?.setMood(m),
      react: (m, ms) => engine.current?.react(m, ms),
      look: (x, y) => engine.current?.look(x, y),
      lookAtElement: (el) => engine.current?.lookAtElement(el),
      poke: () => engine.current?.poke(),
    }),
    []
  );

  return (
    <div
      ref={host}
      className={className}
      style={{ width: size, height: size, ...style }}
      role="img"
      aria-label="Litrova mascot"
    />
  );
});

export default Mascot;
