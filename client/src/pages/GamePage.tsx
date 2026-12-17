import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { GameDetail } from "../../../shared/types";
import { ApiError, api } from "../api/client";
import { ConsensusCard } from "../components/ConsensusCard";
import { GameCard } from "../components/GameCard";
import { ExternalIcon, UsersIcon } from "../components/Icons";
import { PlayerChart } from "../components/PlayerChart";
import { PriceHistoryChart } from "../components/PriceHistoryChart";
import { PriceTag } from "../components/PriceTag";
import { ReviewList } from "../components/ReviewList";
import { Screenshots } from "../components/Screenshots";
import { rememberGame } from "../components/SearchBar";
import { EmptyState, ErrorState } from "../components/States";
import { WishlistButton } from "../components/WishlistButton";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { formatCompact, formatNumber, formatRelative, metacriticTone, reviewTone } from "../lib/format";
import styles from "./GamePage.module.css";

function Scores({ game }: { game: GameDetail }) {
  const steamTone = reviewTone(game.reviews);
  return (
    <div className={styles.scores}>
      <div className={styles.score}>
        <span className={styles.scoreLabel}>Steam reviews</span>
        {game.reviews ? (
          <>
            <span className={`${styles.scoreValue} tone-${steamTone} tabular`}>{game.reviews.percentPositive}%</span>
            <span className={styles.scoreDetail}>
              {game.reviews.label} · {formatCompact(game.reviews.total)} reviews
            </span>
          </>
        ) : (
          <span className={styles.scoreDetail}>No reviews yet</span>
        )}
      </div>
      <div className={styles.score}>
        <span className={styles.scoreLabel}>Metacritic</span>
        {game.metacritic ? (
          <>
            <span
              className={`${styles.scoreValue} ${styles.metascore} ${styles[metacriticTone(game.metacritic.score)]} tabular`}
            >
              {game.metacritic.score}
            </span>
            {game.metacritic.url ? (
              <a href={game.metacritic.url} target="_blank" rel="noreferrer noopener" className={styles.scoreLink}>
                Critic reviews <ExternalIcon size={12} />
              </a>
            ) : (
              <span className={styles.scoreDetail}>Critic score</span>
            )}
          </>
        ) : (
          <span className={styles.scoreDetail}>No critic score listed</span>
        )}
      </div>
    </div>
  );
}

function PurchaseBox({ game }: { game: GameDetail }) {
  const endsAt = game.price?.discountEndsAt;
  return (
    <div className={`panel ${styles.purchase}`}>
      <PriceTag price={game.price} isFree={game.isFree} size="large" />
      {endsAt && <p className={styles.saleEnds}>Sale ends {formatRelative(endsAt * 1000)}</p>}
      <div className={styles.actions}>
        <WishlistButton appid={game.appid} />
        <a href={game.steamUrl} target="_blank" rel="noreferrer noopener" className="button">
          View on Steam <ExternalIcon size={14} />
        </a>
      </div>
      {game.currentPlayers !== null && (
        <p className={styles.playing}>
          <UsersIcon size={16} />
          <span className="tabular">{formatNumber(game.currentPlayers)}</span> playing right now
        </p>
      )}
    </div>
  );
}

function About({ paragraphs }: { paragraphs: string[] }) {
  const [expanded, setExpanded] = useState(false);
  if (paragraphs.length === 0) return null;
  const visible = expanded ? paragraphs : paragraphs.slice(0, 3);
  return (
    <section className="panel" aria-labelledby="about-heading">
      <h2 id="about-heading" className="panel-title">
        About this game
      </h2>
      <div className={styles.about}>
        {visible.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      {paragraphs.length > 3 && (
        <button type="button" className="button button-ghost button-small" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </section>
  );
}

function Related({ appid }: { appid: number }) {
  const { data, isLoading } = useQuery({
    queryKey: ["related", appid],
    queryFn: () => api.related(appid),
    staleTime: 60 * 60_000,
  });
  if (!isLoading && (!data || data.length === 0)) return null;
  return (
    <section className="section" aria-labelledby="related-heading">
      <div className="section-header">
        <h2 id="related-heading">More like this</h2>
      </div>
      {isLoading ? (
        <div className="grid">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="skeleton" style={{ height: 230 }} />
          ))}
        </div>
      ) : (
        <div className="grid">
          {data!.map((game) => (
            <GameCard key={game.appid} game={game} />
          ))}
        </div>
      )}
    </section>
  );
}

export function GamePage() {
  const appid = Number(useParams().appid);
  const valid = Number.isInteger(appid) && appid > 0;
  const {
    data: game,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["game", appid],
    queryFn: () => api.game(appid),
    enabled: valid,
  });
  useDocumentTitle(game?.name ?? null);

  useEffect(() => {
    if (game) rememberGame({ appid: game.appid, name: game.name, image: game.capsuleImage });
  }, [game]);

  if (!valid || (error instanceof ApiError && error.status === 404)) {
    return (
      <div className="container">
        <EmptyState title="Game not found">
          <p>Steam doesn't have a store page for this app.</p>
          <Link to="/" className="button">
            Back to deals
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (error) {
    return (
      <div className="container">
        <ErrorState error={error} onRetry={() => refetch()} />
      </div>
    );
  }
  if (isLoading || !game) {
    return (
      <div className="container">
        <div className="skeleton" style={{ height: 260 }} />
        <div className={styles.layout} style={{ marginTop: 24 }}>
          <div className="skeleton" style={{ height: 420 }} />
          <div className="skeleton" style={{ height: 300 }} />
        </div>
      </div>
    );
  }

  const developer = game.developers.join(", ");
  const publisher = game.publishers.filter((name) => !game.developers.includes(name)).join(", ");
  const platforms = (["windows", "mac", "linux"] as const).filter((platform) => game.platforms[platform]);

  return (
    <div className={styles.page}>
      {game.backgroundImage && (
        <div
          className={styles.backdrop}
          style={{ backgroundImage: `url(${game.backgroundImage})` }}
          aria-hidden="true"
        />
      )}
      <div className="container">
        <header className={styles.hero}>
          <img src={game.headerImage} alt="" className={styles.heroImage} width={460} height={215} />
          <div className={styles.heroText}>
            <h1>{game.name}</h1>
            {game.shortDescription && <p className={styles.description}>{game.shortDescription}</p>}
            <dl className={styles.facts}>
              {developer && (
                <div>
                  <dt>Developer</dt>
                  <dd>{developer}</dd>
                </div>
              )}
              {publisher && (
                <div>
                  <dt>Publisher</dt>
                  <dd>{publisher}</dd>
                </div>
              )}
              {game.releaseDateText && (
                <div>
                  <dt>{game.comingSoon ? "Releases" : "Released"}</dt>
                  <dd>{game.releaseDateText}</dd>
                </div>
              )}
              {platforms.length > 0 && (
                <div>
                  <dt>Platforms</dt>
                  <dd className={styles.platforms}>
                    {platforms
                      .map((platform) =>
                        platform === "mac" ? "macOS" : platform[0]!.toUpperCase() + platform.slice(1),
                      )
                      .join(", ")}
                  </dd>
                </div>
              )}
            </dl>
            {game.genres.length > 0 && (
              <div className="chip-list">
                {game.genres.map((genre) => (
                  <span key={genre} className={`chip ${styles.genre}`}>
                    {genre}
                  </span>
                ))}
              </div>
            )}
          </div>
        </header>

        <div className={styles.layout}>
          <div className={styles.main}>
            {game.screenshots.length > 0 && <Screenshots shots={game.screenshots} name={game.name} />}
            <ConsensusCard appid={game.appid} />
            <PlayerChart appid={game.appid} />
            <PriceHistoryChart appid={game.appid} />
            <About paragraphs={game.about} />
            <ReviewList appid={game.appid} />
          </div>

          <aside className={styles.sidebar}>
            <PurchaseBox game={game} />
            <div className="panel">
              <Scores game={game} />
            </div>
            {game.tags.length > 0 && (
              <div className="panel">
                <h2 className="panel-title">Popular tags</h2>
                <div className="chip-list">
                  {game.tags.map((tag) => (
                    <span key={tag} className="chip">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {game.categories.length > 0 && (
              <div className="panel">
                <h2 className="panel-title">Features</h2>
                <ul className={styles.features}>
                  {game.categories.slice(0, 10).map((category) => (
                    <li key={category}>{category}</li>
                  ))}
                </ul>
                {game.website && (
                  <a href={game.website} target="_blank" rel="noreferrer noopener" className={styles.website}>
                    Official website <ExternalIcon size={12} />
                  </a>
                )}
              </div>
            )}
          </aside>
        </div>

        <Related appid={game.appid} />
      </div>
    </div>
  );
}
