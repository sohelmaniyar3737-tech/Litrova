import { useCallback, useRef } from 'react';
import './BorderGlow.css';

/**
 * Subtle, theme-aware hover border.
 * The child keeps its own background, typography and layout.
 */
export default function BorderGlow({
  children,
  className = '',
  animated = false,
  borderRadius = 16,
  colors = ['#69765d', '#b8ad8d', '#d8dfce'],
  glowIntensity = 0.22,
  glowRadius = 170,
}) {
  const ref = useRef(null);

  const move = useCallback((event) => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    element.style.setProperty('--glow-x', `${event.clientX - rect.left}px`);
    element.style.setProperty('--glow-y', `${event.clientY - rect.top}px`);
  }, []);

  const leave = useCallback(() => {
    ref.current?.style.setProperty('--glow-x', '50%');
    ref.current?.style.setProperty('--glow-y', '50%');
  }, []);

  const safeColors = Array.isArray(colors) && colors.length
    ? colors.slice(0, 3).join(', ')
    : '#69765d, #b8ad8d, #d8dfce';

  return (
    <div
      ref={ref}
      className={`border-glow-card ${animated ? 'is-animated' : ''} ${className}`.trim()}
      style={{
        '--glow-radius': `${Math.max(60, Number(glowRadius) || 170)}px`,
        '--glow-opacity': Math.max(0, Math.min(0.42, Number(glowIntensity) || 0.22)),
        '--glow-border-radius': typeof borderRadius === 'number' ? `${borderRadius}px` : borderRadius,
        '--glow-colors': safeColors,
      }}
      onPointerMove={move}
      onPointerLeave={leave}
    >
      <div className="border-glow-inner">{children}</div>
    </div>
  );
}
