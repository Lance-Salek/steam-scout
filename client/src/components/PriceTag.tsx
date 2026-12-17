import type { Price } from "../../../shared/types";
import { formatCents } from "../lib/format";
import styles from "./PriceTag.module.css";

interface Props {
  price: Price | null;
  isFree: boolean;
  size?: "small" | "large";
}

export function PriceTag({ price, isFree, size = "small" }: Props) {
  const className = `${styles.price} ${size === "large" ? styles.large : ""}`;

  if (isFree) return <span className={className}>Free to play</span>;
  if (!price) return <span className={`${className} ${styles.unavailable}`}>No price yet</span>;

  if (price.discountPercent <= 0) {
    return <span className={`${className} tabular`}>{formatCents(price.finalCents, price.currency)}</span>;
  }

  return (
    <span className={className}>
      <span className={styles.discount}>-{price.discountPercent}%</span>
      <span className={styles.amounts}>
        <s className={`${styles.original} tabular`}>{formatCents(price.initialCents, price.currency)}</s>
        <span className="tabular">{formatCents(price.finalCents, price.currency)}</span>
      </span>
    </span>
  );
}
