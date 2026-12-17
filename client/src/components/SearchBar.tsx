import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { formatPrice } from "../lib/format";
import { readJson, writeJson } from "../lib/storage";
import { ClockIcon, SearchIcon } from "./Icons";
import styles from "./SearchBar.module.css";

const RECENT_KEY = "steam-scout:recent-games";
const MAX_SUGGESTIONS = 6;

interface RecentGame {
  appid: number;
  name: string;
  image: string;
}

type Option =
  { kind: "game"; appid: number; name: string; image: string; detail: string } | { kind: "all"; query: string };

export function rememberGame(game: RecentGame) {
  const recent = readJson<RecentGame[]>(RECENT_KEY, []).filter((item) => item.appid !== game.appid);
  writeJson(RECENT_KEY, [game, ...recent].slice(0, 5));
}

export function SearchBar() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<RecentGame[]>([]);

  const term = useDebouncedValue(value.trim(), 200);
  const { data, isFetching } = useQuery({
    queryKey: ["search", term],
    queryFn: () => api.search(term),
    enabled: term.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });

  // "/" focuses the search box from anywhere, like most developer tools and stores.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const showingRecent = value.trim().length < 2;
  const options: Option[] = showingRecent
    ? recent.map((game) => ({ kind: "game", ...game, detail: "Recently viewed" }))
    : [
        ...(data?.query === term ? data.results : []).slice(0, MAX_SUGGESTIONS).map((game): Option => ({
          kind: "game",
          appid: game.appid,
          name: game.name,
          image: game.capsuleImage,
          detail: [
            formatPrice(game.price, game.isFree),
            game.price && game.price.discountPercent > 0 ? `-${game.price.discountPercent}%` : null,
            game.reviews ? `${game.reviews.percentPositive}% positive` : null,
          ]
            .filter(Boolean)
            .join(" · "),
        })),
        { kind: "all", query: value.trim() },
      ];

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const choose = (option: Option) => {
    if (option.kind === "game") {
      rememberGame({ appid: option.appid, name: option.name, image: option.image });
      navigate(`/app/${option.appid}`);
    } else {
      navigate(`/search?q=${encodeURIComponent(option.query)}`);
    }
    setValue("");
    close();
    inputRef.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + options.length) % options.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[active];
      if (option) choose(option);
      else if (value.trim()) choose({ kind: "all", query: value.trim() });
    } else if (event.key === "Escape") {
      close();
    }
  };

  const expanded = open && options.length > 0;

  return (
    <div className={styles.wrapper}>
      <SearchIcon className={styles.icon} size={17} />
      <input
        ref={inputRef}
        className={styles.input}
        type="search"
        placeholder="Search Steam games, or paste a store link"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => {
          setRecent(readJson<RecentGame[]>(RECENT_KEY, []));
          setOpen(true);
        }}
        onBlur={close}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-label="Search games"
        autoComplete="off"
        spellCheck={false}
      />
      {isFetching && !showingRecent ? (
        <span className={`spinner ${styles.loading}`} />
      ) : (
        <kbd className={styles.kbd}>/</kbd>
      )}

      {expanded && (
        // onMouseDown keeps focus in the input so the list doesn't close before the click lands.
        <ul id={listId} role="listbox" className={styles.list} onMouseDown={(event) => event.preventDefault()}>
          {showingRecent && <li className={styles.heading}>Recently viewed</li>}
          {options.map((option, index) => (
            <li
              key={option.kind === "game" ? option.appid : "all"}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={`${styles.option} ${index === active ? styles.active : ""}`}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(option)}
            >
              {option.kind === "game" ? (
                <>
                  {option.image ? <img src={option.image} alt="" className={styles.thumb} /> : <ClockIcon />}
                  <span className={styles.text}>
                    <span className={styles.name}>{option.name}</span>
                    <span className={styles.detail}>{option.detail}</span>
                  </span>
                </>
              ) : (
                <span className={styles.all}>
                  <SearchIcon size={15} /> See all results for “{option.query}”
                </span>
              )}
            </li>
          ))}
          {!showingRecent && data?.query === term && data.results.length === 0 && (
            <li className={styles.empty}>No games match “{term}”</li>
          )}
        </ul>
      )}
    </div>
  );
}
