import React, { useRef } from 'react';

export interface SignaturePlacement {
  id: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  signatureType: 1 | 2;
  sigSrc: string;
}

interface Props {
  placement: SignaturePlacement;
  containerWidth: number;
  containerHeight: number;
  onMove: (id: string, x: number, y: number) => void;
  onResize: (id: string, w: number, h: number) => void;
  onRemove: (id: string) => void;
}

const PlacedSignature: React.FC<Props> = ({
  placement, containerWidth, containerHeight,
  onMove, onResize, onRemove
}) => {

  const isDragging = useRef(false);
  const dragStart  = useRef({ mx: 0, my: 0, px: 0, py: 0 });

  const absLeft   = placement.x * containerWidth;
  const absTop    = placement.y * containerHeight;
  const absWidth  = placement.width * containerWidth;
  const absHeight = placement.height * containerHeight;

  // ── Move handler ──
  const handlePointerDownMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDragging.current  = true;
    dragStart.current   = {
      mx: e.clientX, my: e.clientY,
      px: placement.x, py: placement.y,
    };

    const handleMove = (pe: PointerEvent) => {
      if (!isDragging.current) return;
      if (pe.cancelable) pe.preventDefault();
      const dx = (pe.clientX - dragStart.current.mx) / containerWidth;
      const dy = (pe.clientY - dragStart.current.my) / containerHeight;
      const newX = Math.max(0, Math.min(
        dragStart.current.px + dx, 
        1 - placement.width
      ));
      const newY = Math.max(0, Math.min(
        dragStart.current.py + dy, 
        1 - placement.height
      ));
      onMove(placement.id, newX, newY);
    };

    const handleUp = (pe: PointerEvent) => {
      isDragging.current = false;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup',   handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup',   handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  // ── Resize handler (bottom-right corner) ──
  const handlePointerDownResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = placement.width;
    const aspect = placement.height / placement.width;

    const handleMove = (pe: PointerEvent) => {
      if (pe.cancelable) pe.preventDefault();
      const dw  = (pe.clientX - startX) / containerWidth;
      const newW = Math.max(0.05, startW + dw);
      // Maintain aspect ratio
      const newH = newW * aspect;
      onResize(placement.id, newW, newH);
    };

    const handleUp = (pe: PointerEvent) => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup',   handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup',   handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return (
    <div
      onPointerDown={handlePointerDownMove}
      style={{
        position:  'absolute',
        left:      absLeft   + 'px',
        top:       absTop    + 'px',
        width:     absWidth  + 'px',
        height:    absHeight + 'px',
        cursor:    'move',
        border:    '1px dashed #0078d4',
        boxSizing: 'border-box',
        userSelect:'none',
        touchAction: 'none',
      }}
    >
      {/* Signature image */}
      <img
        src={placement.sigSrc}
        alt="Signature"
        style={{
          width:           '100%',
          height:          '100%',
          objectFit:       'contain',
          mixBlendMode:    'multiply',
          pointerEvents:   'none',
        }}
      />

      {/* Remove button */}
      <button
        onPointerDown={(e) => {
          e.stopPropagation();
          onRemove(placement.id);
        }}
        style={{
          position:   'absolute',
          top:        -10,
          right:      -10,
          width:       20,
          height:      20,
          borderRadius:'50%',
          background:  'red',
          color:       'white',
          border:      'none',
          cursor:      'pointer',
          fontSize:    12,
          lineHeight:  '20px',
          textAlign:   'center',
          zIndex:      20,
        }}
      >
        ×
      </button>

      {/* Resize handle */}
      <div
        onPointerDown={handlePointerDownResize}
        style={{
          position:   'absolute',
          bottom:     0,
          right:      0,
          width:       12,
          height:      12,
          background: '#0078d4',
          cursor:     'se-resize',
        }}
      />
    </div>
  );
};

export default PlacedSignature;
