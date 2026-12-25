import { memo, useEffect, useRef } from "react";
import { mountPaper } from "./paperRenderer";
export const Paper = memo(function Paper({
  drag,
  paused,
}: {
  drag: boolean;
  paused: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) return mountPaper(ref.current);
  }, []);
  return (
    <div className="paper-field" aria-hidden="true">
      <canvas ref={ref} data-dragging={drag} data-paused={paused} />
    </div>
  );
});
export function Folder() {
  return (
    <div className="folder" aria-hidden="true">
      <div className="cover" />
      <div className="leaf" />
      <div className="leaf doc">
        <b>PDF</b>
        <i />
        <i />
        <i />
      </div>
      <div className="flap">
        <span />
      </div>
    </div>
  );
}
