import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReviewFilter, ReviewSort, UserReview } from "../../../shared/types";
import { api } from "../api/client";
import { formatDate, formatNumber } from "../lib/format";
import { ThumbDownIcon, ThumbUpIcon } from "./Icons";
import styles from "./ReviewList.module.css";

const LONG_REVIEW = 600;

function ReviewCard({ review }: { review: UserReview }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = review.text.length > LONG_REVIEW;
  const text = expanded || !isLong ? review.text : `${review.text.slice(0, LONG_REVIEW).trimEnd()}…`;

  return (
    <article className={styles.review}>
      <header className={styles.reviewHeader}>
        <span className={`${styles.verdict} ${review.votedUp ? styles.up : styles.down}`}>
          {review.votedUp ? <ThumbUpIcon size={16} /> : <ThumbDownIcon size={16} />}
          {review.votedUp ? "Recommended" : "Not recommended"}
        </span>
        <span className="muted tabular">
          {formatNumber(review.playtimeAtReviewHours)} hrs at review · {formatNumber(review.playtimeHours)} hrs total
        </span>
      </header>
      <p className={styles.text}>{text}</p>
      {isLong && (
        <button
          type="button"
          className={`button button-ghost button-small ${styles.more}`}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
      <footer className={styles.reviewFooter}>
        {review.authorAvatar && <img src={review.authorAvatar} alt="" width={22} height={22} loading="lazy" />}
        {review.authorProfileUrl ? (
          <a href={review.authorProfileUrl} target="_blank" rel="noreferrer noopener" className={styles.author}>
            {review.authorName}
          </a>
        ) : (
          <span className={styles.author}>{review.authorName}</span>
        )}
        <span className="muted">{formatDate(review.createdAt)}</span>
        {review.helpfulVotes > 0 && (
          <span className="muted">{formatNumber(review.helpfulVotes)} found this helpful</span>
        )}
        {review.earlyAccess && <span className="chip">Early Access review</span>}
        {review.steamDeck && <span className="chip">Played on Steam Deck</span>}
      </footer>
    </article>
  );
}

export function ReviewList({ appid }: { appid: number }) {
  const [sort, setSort] = useState<ReviewSort>("helpful");
  const [filter, setFilter] = useState<ReviewFilter>("all");

  const reviews = useInfiniteQuery({
    queryKey: ["reviews", appid, sort, filter],
    queryFn: ({ pageParam }) => api.reviews(appid, sort, filter, pageParam),
    initialPageParam: "*",
    getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
    staleTime: 5 * 60_000,
  });

  const items = reviews.data?.pages.flatMap((page) => page.reviews) ?? [];
  // Steam occasionally repeats a review across pages; show each once.
  const unique = items.filter((review, index) => items.findIndex((other) => other.id === review.id) === index);

  return (
    <section className="panel" aria-labelledby="reviews-heading">
      <div className={styles.toolbar}>
        <h2 id="reviews-heading" className="panel-title">
          User reviews
        </h2>
        <div className={styles.filters}>
          <div className="segmented" role="group" aria-label="Sort reviews">
            {(["helpful", "recent"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={sort === value} onClick={() => setSort(value)}>
                {value === "helpful" ? "Most helpful" : "Most recent"}
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Filter reviews">
            {(["all", "positive", "negative"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {value === "all" ? "All" : value === "positive" ? "Positive" : "Negative"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {reviews.isLoading && (
        <div className={styles.list}>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="skeleton" style={{ height: 120 }} />
          ))}
        </div>
      )}
      {reviews.error && <p className="secondary">Reviews couldn't be loaded from Steam right now.</p>}
      {reviews.data && unique.length === 0 && <p className="secondary">No reviews match this filter.</p>}

      <div className={styles.list}>
        {unique.map((review) => (
          <ReviewCard key={review.id} review={review} />
        ))}
      </div>

      {reviews.hasNextPage && (
        <div className={styles.loadMore}>
          <button
            type="button"
            className="button"
            onClick={() => reviews.fetchNextPage()}
            disabled={reviews.isFetchingNextPage}
          >
            {reviews.isFetchingNextPage ? "Loading…" : "Load more reviews"}
          </button>
        </div>
      )}
    </section>
  );
}
