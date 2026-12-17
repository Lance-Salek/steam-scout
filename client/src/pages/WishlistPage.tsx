import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { GameSummary, WishlistItem } from "../../../shared/types";
import { api } from "../api/client";
import { BellIcon } from "../components/Icons";
import { PriceTag } from "../components/PriceTag";
import { ReviewBadge } from "../components/ReviewBadge";
import { EmptyState, ErrorState } from "../components/States";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useSession, useWishlist, wishlistKey } from "../hooks/useSession";
import { formatRelative, isOnSale } from "../lib/format";
import styles from "./ListPage.module.css";

type Sort = "added" | "discount" | "price" | "rating";
type Row = WishlistItem & { game: GameSummary };

function sortRows(rows: Row[], sort: Sort): Row[] {
  const price = (row: Row) => (row.game.isFree ? 0 : (row.game.price?.finalCents ?? Number.MAX_SAFE_INTEGER));
  switch (sort) {
    case "discount":
      return [...rows].sort((a, b) => (b.game.price?.discountPercent ?? 0) - (a.game.price?.discountPercent ?? 0));
    case "price":
      return [...rows].sort((a, b) => price(a) - price(b));
    case "rating":
      return [...rows].sort(
        (a, b) => (b.game.reviews?.percentPositive ?? -1) - (a.game.reviews?.percentPositive ?? -1),
      );
    default:
      return rows;
  }
}

function AlertBanner() {
  const { user } = useSession();
  if (!user) return null;
  const hasChannel = user.discord.linked || user.discord.webhookConfigured;
  const text = !user.notifyOnSale
    ? "Sale alerts are turned off."
    : hasChannel
      ? "You'll get a Discord message when any of these goes on sale."
      : "Connect Discord to get a message when any of these goes on sale.";
  return (
    <div className={`panel ${styles.banner}`}>
      <span className={styles.bannerText}>
        <BellIcon size={18} />
        {text}
      </span>
      {(!hasChannel || !user.notifyOnSale) && (
        <Link to="/account" className="button button-small">
          Set up alerts
        </Link>
      )}
    </div>
  );
}

export function WishlistPage() {
  useDocumentTitle("Wishlist");
  const { user, isLoading: sessionLoading } = useSession();
  const wishlist = useWishlist();
  const client = useQueryClient();
  const [sort, setSort] = useState<Sort>("added");

  const remove = useMutation({
    mutationFn: api.removeFromWishlist,
    onSuccess: () => client.invalidateQueries({ queryKey: wishlistKey }),
  });

  if (sessionLoading) return null;
  if (!user) {
    return (
      <div className="container">
        <EmptyState title="Sign in to see your wishlist">
          <p>Your wishlist is saved to your account so sale alerts can reach you on Discord.</p>
          <Link to="/account?next=/wishlist" className="button button-primary">
            Sign in or create an account
          </Link>
        </EmptyState>
      </div>
    );
  }

  const rows = (wishlist.data ?? []).filter((item): item is Row => item.game !== null);
  const onSaleCount = rows.filter((row) => isOnSale(row.game.price)).length;

  return (
    <div className="container">
      <header className={styles.header}>
        <div>
          <h1>Your wishlist</h1>
          {wishlist.data && (
            <p className="secondary">
              {rows.length} {rows.length === 1 ? "game" : "games"}
              {onSaleCount > 0 && ` · ${onSaleCount} on sale now`}
            </p>
          )}
        </div>
        {rows.length > 1 && (
          <label className={styles.control}>
            <span className="visually-hidden">Sort by</span>
            <select className="input" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              <option value="added">Recently added</option>
              <option value="discount">Biggest discount</option>
              <option value="price">Lowest price</option>
              <option value="rating">Highest rated</option>
            </select>
          </label>
        )}
      </header>

      <AlertBanner />

      {wishlist.isLoading && <div className="skeleton" style={{ height: 240 }} />}
      {wishlist.error && <ErrorState error={wishlist.error} onRetry={() => wishlist.refetch()} />}
      {wishlist.data && rows.length === 0 && (
        <EmptyState title="Nothing here yet">
          <p>Find a game and press “Add to wishlist” on its page.</p>
          <Link to="/" className="button">
            Browse deals
          </Link>
        </EmptyState>
      )}

      <div className={styles.rows}>
        {sortRows(rows, sort).map(({ appid, game }) => (
          <div key={appid} className={styles.row}>
            <Link to={`/app/${appid}`}>
              <img src={game.headerImage} alt="" loading="lazy" />
            </Link>
            <div style={{ minWidth: 0 }}>
              <Link to={`/app/${appid}`} className={styles.rowTitle}>
                {game.name}
              </Link>
              <div className={styles.rowMeta}>
                <ReviewBadge reviews={game.reviews} />
                {game.price?.discountEndsAt && (
                  <span className={styles.saleEnds}>Sale ends {formatRelative(game.price.discountEndsAt * 1000)}</span>
                )}
              </div>
            </div>
            <PriceTag price={game.price} isFree={game.isFree} />
            <button
              type="button"
              className="button button-ghost button-small"
              onClick={() => remove.mutate(appid)}
              disabled={remove.isPending && remove.variables === appid}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
