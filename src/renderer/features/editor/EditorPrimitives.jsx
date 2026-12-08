import React from 'react';
import { MotionSurface } from '../../components/MotionSurfaces';

export function Button({ label, active, children, ...props }) {
  return (
    <button
      type="button"
      className={'ed-button' + (active ? ' active' : '')}
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  );
}

export function Menu({ name, width, className = '', children, ...props }) {
  return (
    <MotionSurface
      effect={['books', 'status', 'tags'].includes(name) ? 'dropdown' : 'popup'}
      className={'ed-menu ed-menu-' + name + (className ? ' ' + className : '')}
      style={width ? { width } : undefined}
      role="group"
      aria-label={name}
      {...props}
    >
      {children}
    </MotionSurface>
  );
}
