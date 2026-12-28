import { useRef, useState, type PointerEvent } from "react";
import type { Region } from "./insight";

type Props = {
  src: string;
  apply: (region: Region) => void;
  cancel: () => void;
};
type Point = [number, number];
function point(e: PointerEvent<HTMLDivElement>): Point {
  const b = e.currentTarget.getBoundingClientRect();
  const clip = (value: number) => Math.max(0, Math.min(1, value));
  return [
    clip((e.clientX - b.left) / b.width),
    clip((e.clientY - b.top) / b.height),
  ];
}
export function RegionPicker({ src, apply, cancel }: Props) {
  const origin = useRef<Point | null>(null);
  const [box, select] = useState<Region | null>(null);
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!origin.current || !e.isPrimary) return;
    const [x, y] = point(e),
      [u, v] = origin.current;
    select({
      x: Math.min(x, u),
      y: Math.min(y, v),
      width: Math.abs(x - u),
      height: Math.abs(y - v),
    });
  }
  return (
    <div className="cropper">
      <p>
        在图上拖出要识别的区域，可以重新拖选。只分析框内的像素，原图保持不变。
      </p>
      <div
        className="selection"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          origin.current = point(e);
          select(null);
        }}
        onPointerMove={drag}
        onPointerUp={(e) => {
          drag(e);
          origin.current = null;
        }}
        onPointerCancel={() => {
          origin.current = null;
          select(null);
        }}
      >
        <img src={src} alt="拖动选择识图区域" draggable={false} />
        {box && (
          <div
            style={{
              left: box.x * 100 + "%",
              top: box.y * 100 + "%",
              width: box.width * 100 + "%",
              height: box.height * 100 + "%",
            }}
          />
        )}
      </div>
      <div className="row">
        <button className="bordered" onClick={cancel}>
          返回
        </button>
        <button
          className="primary"
          disabled={!box || box.width < 0.03 || box.height < 0.03}
          onClick={() => box && apply(box)}
        >
          识别选区
        </button>
      </div>
    </div>
  );
}
