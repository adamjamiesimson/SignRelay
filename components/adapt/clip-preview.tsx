import type { LandmarkClip } from "@/lib/adapt/clip";
import styles from "./adapt.module.css";

const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];

/** Everything a recording keeps, drawn: hand points at the middle of the sign and the wrist's path. */
export function ClipPreview({ clip, label }: { clip: LandmarkClip; label: string }) {
  const visible = (frame: Float32Array, point: number) => Number.isFinite(frame[point * 3]);
  const hands = [0, 21].map(wrist => {
    const frames = clip.filter(frame => visible(frame, wrist));
    return { wrist, middle: frames[frames.length >> 1], path: frames.map(frame => [frame[wrist * 3], frame[wrist * 3 + 1]]) };
  }).filter(hand => hand.middle);
  const points = hands.flatMap(({ wrist, middle, path }) => [...path, ...Array.from({ length: 21 }, (_, joint) => [middle[(wrist + joint) * 3], middle[(wrist + joint) * 3 + 1]])]);
  if (!points.length) return null;
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  const x = Math.min(...xs), y = Math.min(...ys), size = Math.max(Math.max(...xs) - x, Math.max(...ys) - y, 0.05);
  const at = ([px, py]: number[]) => `${((px - x) / size * 84 + 8).toFixed(1)},${((py - y) / size * 84 + 8).toFixed(1)}`;
  return (
    <svg className={styles.preview} viewBox="0 0 100 100" role="img" aria-label={label}>
      {hands.map(({ wrist, middle, path }) => (
        <g key={wrist}>
          <polyline className={styles.previewPath} points={path.map(at).join(" ")} />
          {BONES.map(bone => <polyline key={bone.join()} className={styles.previewBone} points={bone.map(joint => at([middle[(wrist + joint) * 3], middle[(wrist + joint) * 3 + 1]])).join(" ")} />)}
        </g>
      ))}
    </svg>
  );
}
