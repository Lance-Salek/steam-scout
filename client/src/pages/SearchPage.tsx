import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import type { SearchResult } from "../../../shared/types";
import { api } from "../api/client";
import { GameCard } from "../components/GameCard";
import { CardGridSkeleton, EmptyState, ErrorState } from "../components/States";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { isOnSale } from "../lib/format";
import styles from "./ListPage.module.css";

type Sort = "relevance" | "rating" | "price" | "discount";

const KIND_LABEL: Record<SearchResult["kind"], string> = {
  game: "",
  dlc: "DLC",
  demo: "Demo",
  soundtrack: "Soundtrack",
  software: "Software",
  other: "Other",
};

function sortResults(results: SearchResult[], sort: Sort): SearchResult[] {
  const price = (game: SearchResult) => (game.isFree ? 0 : (game.price?.finalCents ?? Number.MAX_SAFE_INTEGER));
  switch (sort) {
    case "rating":
      return [...results].sort((a, b) => (b.reviews?.percentPositive ?? -1) - (a.reviews?.percentPositive ?? -1));
    case "price":
      return [...results].sort((a, b) => price(a) - price(b));
    case "discount":
      return [...results].sort((a, b) => (b.price?.discountPercent ?? 0) - (a.price?.discountPercent ?? 0));
    default:
      return results;
  }
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  const includeExtras = params.get("extras") === "1";
  const sort = (params.get("sort") as Sort | null) ?? "relevance";
  const saleOnly = params.get("sale") === "1";
  useDocumentTitle(q ? `Search: ${q}` : "Search");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["search", q, includeExtras],
    queryFn: () => api.search(q, includeExtras),
    enabled: q.length > 0,
  });

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  if (!q) {
    return (
      <div className="container">
        <EmptyState title="Search for a game">
          <p>Type a name in the search bar above, or paste a Steam store link.</p>
        </EmptyState>
      </div>
    );
  }

  const results = sortResults(data?.results ?? [], sort).filter((game) => !saleOnly || isOnSale(game.price));

  return (
    <div className="container">
      <header className={styles.header}>
        <div>
          <h1>Results for “{q}”</h1>
          {data && (
            <p className="secondary">
              {results.length} {results.length === 1 ? "match" : "matches"} on Steam
            </p>
          )}
        </div>
        <div className={styles.controls}>
          <label className={styles.control}>
            <span className="visually-hidden">Sort by</span>
            <select className="input" value={sort} onChange={(event) => update("sort", event.target.value)}>
              <option value="relevance">Best match</option>
              <option value="rating">Highest rated</option>
              <option value="price">Lowest price</option>
              <option value="discount">Biggest discount</option>
            </select>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={saleOnly}
              onChange={(event) => update("sale", event.target.checked ? "1" : null)}
            />
            On sale
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={includeExtras}
              onChange={(event) => update("extras", event.target.checked ? "1" : null)}
            />
            Include DLC and soundtracks
          </label>
        </div>
      </header>

      {isLoading && <CardGridSkeleton />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && results.length === 0 && (
        <EmptyState title="No matches">
          <p>Try a shorter or differently spelled name{saleOnly ? ", or turn off the On sale filter" : ""}.</p>
        </EmptyState>
      )}
      <div className="grid">
        {results.map((game) => (
          <GameCard
            key={game.appid}
            game={game}
            note={KIND_LABEL[game.kind] ? <span className="chip">{KIND_LABEL[game.kind]}</span> : undefined}
          />
        ))}
      </div>
    </div>
  );
}
