import React from 'react';
import { useOverlayTransition } from '../../lib/motionUtils';

interface AnimatedSectionProps {
  children: React.ReactNode;
  className?: string;
  stagger?: 1 | 2 | 3 | 4;
}

export const AnimatedSection: React.FC<AnimatedSectionProps> = ({
  children,
  className = '',
  stagger,
}) => {
  const staggerClass = stagger ? `vm-stagger-${stagger}` : '';
  return <div className={`vm-section-enter ${staggerClass} ${className}`.trim()}>{children}</div>;
};

interface AnimatedModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode | ((requestClose: () => void) => React.ReactNode);
  backdropClassName?: string;
  panelClassName?: string;
  zIndexClass?: string;
  closeOnBackdrop?: boolean;
}

export const AnimatedModal: React.FC<AnimatedModalProps> = ({
  isOpen,
  onClose,
  children,
  backdropClassName = 'bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto',
  panelClassName = 'bg-white border border-border rounded-xl shadow-2xl max-w-md w-full my-auto overflow-hidden',
  zIndexClass = 'z-50',
  closeOnBackdrop = true,
}) => {
  const { mounted, exiting, requestClose } = useOverlayTransition(isOpen, onClose, 150);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} ${backdropClassName} ${
        exiting ? 'vm-backdrop-exit' : 'vm-backdrop-enter'
      }`}
      onClick={
        closeOnBackdrop
          ? (e) => {
              if (e.target === e.currentTarget) requestClose();
            }
          : undefined
      }
    >
      <div className={`${panelClassName} ${exiting ? 'vm-modal-exit' : 'vm-modal-enter'}`}>
        {typeof children === 'function' ? children(requestClose) : children}
      </div>
    </div>
  );
};

interface AnimatedDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode | ((requestClose: () => void) => React.ReactNode);
  zIndexClass?: string;
  panelClassName?: string;
}

export const AnimatedDrawer: React.FC<AnimatedDrawerProps> = ({
  isOpen,
  onClose,
  children,
  zIndexClass = 'z-50',
  panelClassName = 'bg-white border-l border-border shadow-2xl w-full max-w-2xl h-full flex flex-col overflow-hidden',
}) => {
  const { mounted, exiting, requestClose } = useOverlayTransition(isOpen, onClose, 160);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 bg-slate-900/60 backdrop-blur-xs ${zIndexClass} flex items-center justify-end overflow-hidden ${
        exiting ? 'vm-backdrop-exit' : 'vm-backdrop-enter'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className={`${panelClassName} ${exiting ? 'vm-drawer-exit' : 'vm-drawer-enter'}`}>
        {typeof children === 'function' ? children(requestClose) : children}
      </div>
    </div>
  );
};
