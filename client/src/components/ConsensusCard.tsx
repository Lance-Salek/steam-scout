import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import styles from "./ConsensusCard.module.css";

export function ConsensusCard({ appid }: { appid: number }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["consensus", appid],
    queryFn: () => api.consensus(appid),
    staleTime: 60 * 60_000,
  });

  return (
    <section className="panel" aria-labelledby="consensus-heading">
      <h2 id="consensus-heading" className="panel-title">
        What players are saying
      </h2>

      {isLoading && (
        <div className={styles.loading}>
          <span className="spinner" />
          <span className="secondary">Reading through reviews…</span>
        </div>
      )}
      {error && <p className="secondary">The review summary isn't available right now.</p>}
      {!isLoading && !error && !data && <p className="secondary">Not enough reviews yet to summarize.</p>}

      {data && (
        <>
          <p className={styles.verdict}>{data.verdict}</p>
          <div className={styles.columns}>
            {data.pros.length > 0 && (
              <div>
                <h3 className={`${styles.heading} tone-positive`}>Praised</h3>
                <ul className={styles.list}>
                  {data.pros.map((pro) => (
                    <li key={pro}>{pro}</li>
                  ))}
                </ul>
              </div>
            )}
            {data.cons.length > 0 && (
              <div>
                <h3 className={`${styles.heading} tone-negative`}>Common complaints</h3>
                <ul className={styles.list}>
                  {data.cons.map((con) => (
                    <li key={con}>{con}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <p className={styles.source}>
            {data.source === "ai"
              ? `Summarized by Claude from ${data.sampleSize} of the most helpful positive and negative reviews.`
              : `Based on which topics come up most in ${data.sampleSize} of the most helpful reviews.`}
          </p>
        </>
      )}
    </section>
  );
}
