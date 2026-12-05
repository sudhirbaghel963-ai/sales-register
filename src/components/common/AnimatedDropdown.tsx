import React from 'react';
import { usePresence } from '../../lib/motionUtils';

interface AnimatedDropdownProps extends React.HTMLAttributes<HTMLDivElement> {
  isOpen: boolean;
  exitMs?: number;
  children: React.ReactNode;
}

/**
 * Reusable dropdown transition wrapper with smooth enter (350ms) and exit (250ms) animations.
 */
export const AnimatedDropdown: React.FC<AnimatedDropdownProps> = ({
  isOpen,
  exitMs = 250,
  className = '',
  children,
  ...rest
}) => {
  const { mounted, isExiting } = usePresence(isOpen, exitMs);

  if (!mounted || React.Children.toArray(children).length === 0) {
    return null;
  }

  return (
    <div
      className={`${
        isExiting ? 'vm-dropdown-exit pointer-events-none' : 'vm-dropdown-enter'
      } ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
};
