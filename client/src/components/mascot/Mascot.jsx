
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react';

import { createMascot } from './mascot3d.js';

const POSITION_KEY = 'litrova_lito_position';
const DRAG_THRESHOLD = 5;

const Mascot = forwardRef(function Mascot(
  {
    mood = 'idle',
    size = 260,
    followPointer = true,
    sleepAfter = 25000,
    intro = true,
    palette = 'lito',
    onPoke,
    className,
    style,
    draggable = false
  },
  ref
) {
  const host = useRef(null);
  const engine = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);

  const [position, setPosition] = useState(() => {
    if (!draggable) return null;

    try {
      const saved = JSON.parse(localStorage.getItem(POSITION_KEY));

      if (
        Number.isFinite(saved?.x) &&
        Number.isFinite(saved?.y)
      ) {
        return saved;
      }
    } catch {}

    return {
      x: Math.max(12, window.innerWidth - size - 24),
      y: Math.max(12, window.innerHeight - size - 24)
    };
  });

  useEffect(() => {
    engine.current = createMascot(host.current, {
      mood,
      followPointer,
      sleepAfter,
      intro,
      palette,
      onPoke
    });

    return () => {
      engine.current?.dispose();
      engine.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engine.current?.setMood(mood);
  }, [mood]);

  useImperativeHandle(
    ref,
    () => ({
      setMood: m => engine.current?.setMood(m),
      react: (m, ms) => engine.current?.react(m, ms),
      look: (x, y) => engine.current?.look(x, y),
      lookAtElement: el => engine.current?.lookAtElement(el),
      poke: () => engine.current?.poke()
    }),
    []
  );

  useEffect(() => {
    if (!draggable) return;

    function keepInsideScreen() {
      setPosition(current => {
        if (!current) return current;

        return {
          x: Math.max(0, Math.min(current.x, window.innerWidth - size)),
          y: Math.max(0, Math.min(current.y, window.innerHeight - size))
        };
      });
    }

    window.addEventListener('resize', keepInsideScreen);

    return () => {
      window.removeEventListener('resize', keepInsideScreen);
    };
  }, [draggable, size]);

  function handlePointerDown(e) {
    if (!draggable) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const rect = host.current.getBoundingClientRect();

    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      initialX: rect.left,
      initialY: rect.top,
      moved: false,
      lastX: rect.left,
      lastY: rect.top
    };

    host.current.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e) {
    const current = drag.current;

    if (!current || current.pointerId !== e.pointerId) return;

    const dx = e.clientX - current.startX;
    const dy = e.clientY - current.startY;

    if (
      !current.moved &&
      Math.hypot(dx, dy) < DRAG_THRESHOLD
    ) {
      return;
    }

    current.moved = true;

    const x = Math.max(
      0,
      Math.min(current.initialX + dx, window.innerWidth - size)
    );

    const y = Math.max(
      0,
      Math.min(current.initialY + dy, window.innerHeight - size)
    );

    current.lastX = x;
    current.lastY = y;

    setPosition({ x, y });
    e.preventDefault();
  }

  function handlePointerUp(e) {
    const current = drag.current;

    if (!current || current.pointerId !== e.pointerId) return;

    if (current.moved) {
      const finalPosition = {
        x: current.lastX,
        y: current.lastY
      };

      setPosition(finalPosition);

      try {
        localStorage.setItem(
          POSITION_KEY,
          JSON.stringify(finalPosition)
        );
      } catch {}

      suppressClick.current = true;

      window.setTimeout(() => {
      suppressClick.current = false;
      }, 250);
    }

    drag.current = null;
  }

function handleLostPointerCapture(e) {
  if (drag.current?.pointerId === e.pointerId) {
    drag.current = null;
  }
}

  useEffect(() => {
    if (!draggable || !host.current) return;

    const element = host.current;

    function blockDragClick(e) {
      if (!suppressClick.current) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      suppressClick.current = false;
    }

    element.addEventListener('click', blockDragClick, true);

    return () => {
      element.removeEventListener('click', blockDragClick, true);
    };
  }, [draggable]);

  return (
    <div
      ref={host}
      className={className}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handleLostPointerCapture}
      style={{
        width: size,
        height: size,
        ...style,
        ...(draggable
          ? {
              position: 'fixed',
              left: position?.x ?? Math.max(12, window.innerWidth - size - 24),
              top: position?.y ?? Math.max(12, window.innerHeight - size - 24),
              zIndex: 1000,
              touchAction: 'none',
              cursor: 'grab',
              userSelect: 'none'
            }
          : {})
      }}
      role="img"
      aria-label="Litrova mascot"
    />
  );
});

export default Mascot;
