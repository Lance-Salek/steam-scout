import type { MouseEvent } from "react";
import { useWishlistToggle } from "../hooks/useSession";
import { HeartIcon } from "./Icons";
import styles from "./WishlistButton.module.css";

interface Props {
  appid: number;
  variant?: "icon" | "full";
}

export function WishlistButton({ appid, variant = "full" }: Props) {
  const { isWishlisted, toggle, isPending } = useWishlistToggle(appid);
  const label = isWishlisted ? "Remove from wishlist" : "Add to wishlist";

  const onClick = (event: MouseEvent) => {
    // Cards wrap the button in a link; keep the click from navigating.
    event.preventDefault();
    event.stopPropagation();
    toggle();
  };

  if (variant === "icon") {
    return (
      <button
        type="button"
        className={`${styles.icon} ${isWishlisted ? styles.active : ""}`}
        onClick={onClick}
        aria-pressed={isWishlisted}
        aria-label={label}
        title={label}
        disabled={isPending}
      >
        <HeartIcon size={16} filled={isWishlisted} />
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`button ${isWishlisted ? styles.fullActive : "button-primary"}`}
      onClick={onClick}
      aria-pressed={isWishlisted}
      disabled={isPending}
    >
      <HeartIcon size={16} filled={isWishlisted} />
      {isWishlisted ? "On your wishlist" : "Add to wishlist"}
    </button>
  );
}
