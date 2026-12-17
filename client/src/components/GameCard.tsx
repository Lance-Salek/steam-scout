import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { GameSummary } from "../../../shared/types";
import { PriceTag } from "./PriceTag";
import { ReviewBadge } from "./ReviewBadge";
import { WishlistButton } from "./WishlistButton";
import styles from "./GameCard.module.css";

interface Props {
  game: GameSummary;
  /** Extra line under the title, e.g. why a game was recommended. */
  note?: ReactNode;
  footer?: ReactNode;
  showWishlist?: boolean;
}

export function GameCard({ game, note, footer, showWishlist = true }: Props) {
  return (
    <article className={styles.card}>
      <Link to={`/app/${game.appid}`} className={styles.link}>
        <div className={styles.media}>
          <img src={game.headerImage} alt="" loading="lazy" width={460} height={215} />
        </div>
        <div className={styles.body}>
          <h3 className={styles.title}>{game.name}</h3>
          {note && <p className={styles.note}>{note}</p>}
          {game.tags.length > 0 && (
            <div className={`chip-list ${styles.tags}`}>
              {game.tags.slice(0, 3).map((tag) => (
                <span key={tag} className="chip">
                  {tag}
                </span>
              ))}
            </div>
          )}
          <div className={styles.meta}>
            <ReviewBadge reviews={game.reviews} variant="compact" />
            <PriceTag price={game.price} isFree={game.isFree} />
          </div>
          {footer}
        </div>
      </Link>
      {showWishlist && (
        <div className={styles.wishlist}>
          <WishlistButton appid={game.appid} variant="icon" />
        </div>
      )}
    </article>
  );
}
