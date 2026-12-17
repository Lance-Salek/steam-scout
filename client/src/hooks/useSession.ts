import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { User, WishlistItem } from "../../../shared/types";
import { api } from "../api/client";

export const sessionKey = ["session"] as const;
export const wishlistKey = ["wishlist"] as const;

export function useSession() {
  const query = useQuery({ queryKey: sessionKey, queryFn: api.me, staleTime: 5 * 60_000 });
  return { user: query.data ?? null, isLoading: query.isLoading };
}

export function useAppConfig() {
  return useQuery({ queryKey: ["config"], queryFn: api.config, staleTime: Infinity }).data;
}

/** Updates the cached session after sign-in, sign-out or a profile change. */
export function useSetSession() {
  const client = useQueryClient();
  return (user: User | null) => {
    client.setQueryData(sessionKey, user);
    if (!user) client.removeQueries({ queryKey: wishlistKey });
    else client.invalidateQueries({ queryKey: wishlistKey });
  };
}

export function useWishlist() {
  const { user } = useSession();
  return useQuery({ queryKey: wishlistKey, queryFn: api.wishlist, enabled: user !== null, staleTime: 60_000 });
}

/**
 * Wishlist membership for one game plus a toggle. The toggle updates the cache
 * optimistically and rolls back if the request fails. Signed-out visitors are
 * sent to the account page and returned afterwards.
 */
export function useWishlistToggle(appid: number) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { user } = useSession();
  const { data } = useWishlist();
  const isWishlisted = data?.some((item) => item.appid === appid) ?? false;

  const mutation = useMutation({
    mutationFn: (add: boolean) => (add ? api.addToWishlist(appid) : api.removeFromWishlist(appid)),
    onMutate: async (add) => {
      await client.cancelQueries({ queryKey: wishlistKey });
      const previous = client.getQueryData<WishlistItem[]>(wishlistKey);
      client.setQueryData<WishlistItem[]>(wishlistKey, (items = []) =>
        add ? [{ appid, addedAt: Date.now(), game: null }, ...items] : items.filter((item) => item.appid !== appid),
      );
      return { previous };
    },
    onError: (_error, _add, context) => client.setQueryData(wishlistKey, context?.previous),
    onSettled: () => client.invalidateQueries({ queryKey: wishlistKey }),
  });

  const toggle = () => {
    if (!user) {
      navigate(`/account?next=${encodeURIComponent(`/app/${appid}`)}`);
      return;
    }
    mutation.mutate(!isWishlisted);
  };

  return { isWishlisted, toggle, isPending: mutation.isPending, error: mutation.error };
}
