export type PopoverBox = {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
};

export function placePopover(
  anchor: HTMLElement,
  options?: { minWidth?: number; estimatedHeight?: number }
): PopoverBox {
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(
    Math.max(rect.width, options?.minWidth ?? rect.width),
    window.innerWidth - 16
  );
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const estimatedHeight = options?.estimatedHeight ?? 280;
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  const openUp = spaceBelow < estimatedHeight && rect.top > spaceBelow;

  if (openUp) {
    return {
      bottom: window.innerHeight - rect.top + 6,
      left,
      width,
    };
  }

  return {
    top: rect.bottom + 6,
    left,
    width,
  };
}
