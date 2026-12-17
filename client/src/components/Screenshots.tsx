import { useState } from "react";
import type { Screenshot } from "../../../shared/types";
import styles from "./Screenshots.module.css";

export function Screenshots({ shots, name }: { shots: Screenshot[]; name: string }) {
  const [index, setIndex] = useState(0);
  const current = shots[index];
  if (!current) return null;

  return (
    <div className={styles.gallery}>
      <a href={current.full} target="_blank" rel="noreferrer noopener" className={styles.main}>
        <img src={current.full} alt={`${name} screenshot ${index + 1} of ${shots.length}`} />
      </a>
      <div className={styles.thumbs} role="list">
        {shots.map((shot, i) => (
          <button
            key={shot.thumbnail}
            type="button"
            role="listitem"
            className={`${styles.thumb} ${i === index ? styles.active : ""}`}
            onClick={() => setIndex(i)}
            aria-label={`Show screenshot ${i + 1}`}
            aria-current={i === index}
          >
            <img src={shot.thumbnail} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </div>
  );
}
