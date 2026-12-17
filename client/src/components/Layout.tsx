import { Suspense, useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useSession, useWishlist } from "../hooks/useSession";
import { SearchBar } from "./SearchBar";
import styles from "./Layout.module.css";

export function Layout() {
  const { user } = useSession();
  const { data: wishlist } = useWishlist();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const navClass = ({ isActive }: { isActive: boolean }) => `${styles.navLink} ${isActive ? styles.navActive : ""}`;

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={`container ${styles.headerInner}`}>
          <NavLink to="/" className={styles.brand} aria-label="Steam Scout home">
            <img src="/favicon.svg" alt="" width={26} height={26} />
            <span>Steam Scout</span>
          </NavLink>
          <div className={styles.search}>
            <SearchBar />
          </div>
          <nav className={styles.nav} aria-label="Main">
            <NavLink to="/" end className={navClass}>
              Deals
            </NavLink>
            <NavLink to="/advisor" className={navClass}>
              Advisor
            </NavLink>
            <NavLink to="/wishlist" className={navClass}>
              Wishlist
              {user && wishlist && wishlist.length > 0 && <span className={styles.count}>{wishlist.length}</span>}
            </NavLink>
            <NavLink to="/account" className={navClass}>
              {user ? user.displayName : "Sign in"}
            </NavLink>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <Suspense
          fallback={
            <div className="container" aria-busy="true">
              <div className="skeleton" style={{ height: 240 }} />
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>

      <footer className={styles.footer}>
        <div className="container">
          <p>
            Game data from the Steam store. Player history from SteamCharts. Deal ratings and price history from
            CheapShark. Not affiliated with Valve.
          </p>
        </div>
      </footer>
    </div>
  );
}
