import type { ReviewStats } from "../../../shared/types";
import { formatCompact, reviewTone } from "../lib/format";

interface Props {
  reviews: ReviewStats | null;
  /** "compact" shows only the percentage, for dense cards. */
  variant?: "compact" | "full";
}

export function ReviewBadge({ reviews, variant = "full" }: Props) {
  if (!reviews) return <span className="muted">No reviews yet</span>;
  const tone = reviewTone(reviews);
  const title = `${reviews.label}: ${reviews.percentPositive}% of ${reviews.total.toLocaleString("en-US")} reviews are positive`;

  if (variant === "compact") {
    return (
      <span className={`tone-${tone} tabular`} title={title}>
        {reviews.percentPositive}% positive
      </span>
    );
  }
  return (
    <span title={title}>
      <span className={`tone-${tone}`}>{reviews.label}</span>{" "}
      <span className="muted tabular">
        ({reviews.percentPositive}% of {formatCompact(reviews.total)})
      </span>
    </span>
  );
}
