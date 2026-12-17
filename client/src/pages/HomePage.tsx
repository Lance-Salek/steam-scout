import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { Deal, GameSummary } from "../../../shared/types";
import { api } from "../api/client";
import { GameCard } from "../components/GameCard";
import { PriceTag } from "../components/PriceTag";
import { CardGridSkeleton, ErrorState } from "../components/States";
import { useSession, useWishlist } from "../hooks/useSession";
import { formatCents, formatCompact, isOnSale } from "../lib/format";
import styles from "./HomePage.module.css";

function DealNote({ deal }: { deal: Deal }) {
  if (deal.historicalLowCents === null || !deal.price) return null;
  if (deal.price.finalCents <= deal.historicalLowCents) {
    return <span className={styles.lowest}>Lowest price ever</span>;
  }
  return <span className="muted">Lowest ever {formatCents(deal.historicalLowCents)}</span>;
}

function WishlistRail() {
  const { user } = useSession();
  const { data } = useWishlist();

  if (!user) {
    return (
      <section className={`section panel ${styles.callout}`}>
        <div>
          <h2>Track the games you want</h2>
          <p className="secondary">
            Make a free account to keep a wishlist, and Steam Scout will message you on Discord when one goes on sale.
          </p>
        </div>
        <Link to="/account" className="button button-primary">
          Create an account
        </Link>
      </section>
    );
  }

  const games = (data ?? []).map((item) => item.game).filter((game): game is GameSummary => game !== null);
  if (games.length === 0) return null;

  const onSale = games.filter((game) => isOnSale(game.price));
  const ordered = [...onSale, ...games.filter((game) => !isOnSale(game.price))].slice(0, 8);

  return (
    <section className="section">
      <div className="section-header">
        <div>
          <h2>Your wishlist</h2>
          <p className="secondary">
            {onSale.length > 0
              ? `${onSale.length} of ${games.length} ${games.length === 1 ? "game is" : "games are"} on sale right now`
              : "Nothing on sale right now. We'll let you know."}
          </p>
        </div>
        <Link to="/wishlist">View all</Link>
      </div>
      <div className="grid">
        {ordered.map((game) => (
          <GameCard key={game.appid} game={game} />
        ))}
      </div>
    </section>
  );
}

export function HomePage() {
  const home = useQuery({ queryKey: ["home"], queryFn: api.home, staleTime: 10 * 60_000 });

  return (
    <div className="container">
      <header className={styles.intro}>
        <h1>Steam deals worth your time</h1>
        <p className="secondary">
          Discounts on well-reviewed games, ranked by how good the deal is. Search for any game to see its reviews,
          player counts and price history.
        </p>
      </header>

      <WishlistRail />

      <section className="section">
        <div className="section-header">
          <h2>Best deals on popular games</h2>
          <span className="muted">Games with 2,000+ reviews and at least 75% positive</span>
        </div>
        {home.isLoading && <CardGridSkeleton />}
        {home.error && <ErrorState error={home.error} onRetry={() => home.refetch()} />}
        {home.data && home.data.deals.length === 0 && (
          <p className="secondary">
            No big discounts on popular games right now. Check back during the next Steam sale.
          </p>
        )}
        {home.data && (
          <div className="grid">
            {home.data.deals.map((deal) => (
              <GameCard key={deal.appid} game={deal} footer={<DealNote deal={deal} />} />
            ))}
          </div>
        )}
      </section>

      <div className={styles.split}>
        <section className="section">
          <div className="section-header">
            <h2>Most played right now</h2>
          </div>
          {home.error && <p className="secondary">Player counts are unavailable right now.</p>}
          {!home.error && (
            <ol className={`panel ${styles.chart}`}>
              {home.isLoading &&
                Array.from({ length: 6 }, (_, index) => <li key={index} className="skeleton" style={{ height: 44 }} />)}
              {home.data?.mostPlayed.map((game) => (
                <li key={game.appid}>
                  <Link to={`/app/${game.appid}`} className={styles.chartRow}>
                    <span className={`${styles.rank} tabular`}>{game.rank}</span>
                    <img src={game.capsuleImage} alt="" loading="lazy" />
                    <span className={styles.chartName}>{game.name}</span>
                    <span className={`${styles.players} tabular`}>
                      {game.currentPlayers !== null ? `${formatCompact(game.currentPlayers)} playing` : ""}
                    </span>
                    <span className={styles.chartPrice}>
                      <PriceTag price={game.price} isFree={game.isFree} />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="section">
          <div className="section-header">
            <h2>Not sure what to play?</h2>
          </div>
          <div className={`panel ${styles.advisor}`}>
            <p>
              Answer a few questions about what you enjoy, or just describe it, and the advisor will suggest games that
              fit.
            </p>
            <ul className={styles.examples}>
              <li>“A cozy farming game I can play co-op”</li>
              <li>“Something like Hades but slower paced”</li>
              <li>“A long RPG under $20 with a great story”</li>
            </ul>
            <Link to="/advisor" className="button button-primary">
              Open the advisor
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
